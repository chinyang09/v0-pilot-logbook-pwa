# CLAUDE.md — AI Assistant Guide for OOOI Pilot Logbook PWA

## Project Overview

**OOOI** is a professional pilot logbook Progressive Web App named after the four critical flight times: Out, Off, On, In. It is an offline-first PWA with cloud synchronization, passkey-based authentication, and OCR capabilities for digitizing handwritten logbook entries.

Deployed on **Vercel** from `main` (previews per branch). It is no longer built in v0: the README carries no v0 mention, and console logs that were `[v0]` are `[App]`.

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) with React 19 |
| Language | TypeScript 5 (strict mode) |
| Styling | Tailwind CSS v4 with OKLch color space |
| UI Components | shadcn/ui (New York style) + Radix UI primitives |
| Icons | Lucide React |
| Local DB | Dexie (IndexedDB wrapper) |
| Cloud DB | MongoDB 6 |
| Auth | WebAuthn passkeys + TOTP 2FA |
| Data Fetching | SWR + Dexie React hooks |
| Forms | Custom hooks (`useCrewForm`, `useDraft`) — no form library |
| OCR | PP-OCRv4 models (`@gutenye/ocr-models`) on ONNX Runtime — our own pipeline, `lib/ocr/engine/` |
| Charts | Hand-drawn SVG/DOM (the FDP timeline) — no chart library; Recharts was removed with its last chart |
| Package Manager | pnpm (not npm) |
| Bundler | Webpack (not Turbopack) |

## Commands

```bash
pnpm dev          # Start dev server (Next.js with Webpack)
pnpm build        # Production build (8GB heap for OCR models)
pnpm lint         # Run ESLint
pnpm test         # Run the Vitest suite once
pnpm test:watch   # Vitest in watch mode
pnpm test:e2e     # The built app in a browser (`pnpm build` first)
pnpm typecheck    # tsc, no output
pnpm lint:ci      # ESLint, failing past the warnings there already are
pnpm start        # Run production server
pnpm install      # Install dependencies (MUST use pnpm, not npm)
```

**Important:** This project uses **pnpm** as its package manager. Vercel deploys with `frozen-lockfile`, so the `pnpm-lock.yaml` must stay in sync with `package.json`. **Never use `npm install`** to add dependencies — always use `pnpm add <package>` (or `pnpm add -D <package>` for dev deps). Using npm will only update `package-lock.json` and the Vercel build will fail.

### Pull requests — always

**Every push to a working branch gets a pull request** (the owner, Dec 2026:
"can we always do a pull request"). After pushing, open one against `main`
if the branch has none open, or let the push update the open one; a branch
whose PR has merged gets a NEW one for the commits since. The owner does not
need to ask each time — this line is the standing request.

**Open it and leave it — do not watch it** (the owner, Dec 2026: "Do not
initiate to track PR, just create PR will do"): no PR-activity subscription
and no scheduled check-ins after opening one, unless the owner asks for it.

### Testing

**Vitest** is configured (`vitest.config.ts`, devDependency) and the suite must
stay green. There are no component rendering tests: this suite is
**pure-function** coverage of the logic that is expensive to get wrong, kept next
to its subject in `__tests__/`; the app itself is opened by the browser tests.

**The checks run on every pull request** (`.github/workflows/checks.yml`, 2 Jan
2027, the owner's yes): types, lint, the suite in three parts, and the browser
tests. Under a minute, the browser a few. Red there is red here: fix it before
handing the PR over.

**Browser tests** (`e2e/`, `vitest.e2e.config.ts`): Vitest still, driving
Chromium with the `playwright` library. Nothing outside is needed (`e2e/app.ts`):
each page's calls to `/api` are answered in the test, the sync by the REAL route on
`fake-mongo`, so two devices are two browser profiles with the deployed server code
between them. They cover: every page opens with no error; a flight added on the
phone is on the iPad and back; one field changed on both; a delete undone; an
import and the import taken back; CSV, PDF and backup; signing; the date wheels; a
cold start with no network, into a flight; a newer version said and moved to. In a
container with its own Chromium, `CHROMIUM_PATH`. A failed test leaves each
device's screen in `e2e/failed/` (an artifact of the run on GitHub). Write one for a
journey, not for a rule: a rule is a pure test, and runs in a millisecond.
The first day they ran they found a question asked behind a dialog that no tap
could answer.

The logic's own tests:

| Area | What it pins down |
|---|---|
| `lib/utils/roster/__tests__/` | reconciler classification, repeated-route matching, the spilled-duty match window, import decisions + retention, report tracking, pilot-role rules, sim dedup, tracked fields, the accepted-comparison stamp, that the single-pass acclimatisation equals its per-item definition, the rolling windows in six time zones (`rolling-windows.test.ts`), the duty timeline's blocks (duty vs FDP, the FDP's limit at the last on-blocks) and the state at its pointer, the rolling limits at an instant (equal to the day figure once duties end), the Legality Check on rosters from the real pipeline (`legality-check.test.ts` — days on in a row, hours going over days later, para 4, a call-out, a swap, a layover, documents, only what the change makes worse, an extra turn as one duty, asked while running late), what an import leaves alone — a signed or locked flight, today's flown sector, a currency the pilot keeps by hand (`import-keeps-yours.test.ts`) —, what a new roster withdraws, moves and says it changed (`roster-diff.test.ts`), simulator sessions paired together (`sim-dedup.test.ts`), and `fifth-schedule-scenarios.test.ts` — the Fifth and First Schedules clause by clause as worked scenarios through the real pipeline, days off (para 5) included; `fdp-pipeline.test.ts` — `runFDPPipeline` itself on the owner's part-flown day (7 Nov 26) and the dashboard on a late last leg |
| `lib/utils/parsers/__tests__/` | PDF row merge, crew-column wrapping, Flt-time/PIC bleed, logbook→sector mapping, aircraft type map, time-reference normalisation, and a REAL schedule PDF (`fixtures/schedule-oct-2026-local-base.pdf`) run through the actual extractor — and `schedule-report-totals.test.ts`, that report's own Total Hours and Statistics equal to the figures the app works out from its flights through the REAL FDP pipeline (block, duty, time away, off / flight / training days, landings) |
| `lib/utils/roster/__tests__/duty-break.test.ts`, `lib/airports/__tests__/place-name.test.ts` | where one duty ends and the next begins (eight hours on the ground; a rest cut to 8:00 a finding, never a day-long duty); what a place is called, off the bundled airports |
| `lib/utils/parsers/__tests__/utc-storage.test.ts`, `report-clock.test.ts`, `lib/utils/roster/__tests__/month-ahead.test.ts` | the same days printed in all three clocks stored as one UTC, through both real parsers; which clock a crew logbook report is in; a month ahead at home's month edges, and what is wrong with it |
| `lib/utils/parsers/__tests__/logbook-report.test.ts`, `lib/utils/roster/__tests__/logbook-compare.test.ts` | the crew logbook report: whose it is, its totals, the sun at the wheels, a return to ramp, an aeroplane nobody can look up; the company's logbook against the pilot's, and the message for crew records |
| `lib/utils/parsers/__tests__/crew-resolver.test.ts` | a name the crew logbook cuts at 20 letters: the one card it can be, two it could be, the pilot's own |
| `lib/utils/parsers/shared/__tests__/pooled-map.test.ts` | the bounded fan-out both enrichment chains end in |
| `lib/lookup/__tests__/flightstats.test.ts`, `lib/lookup/__tests__/flightaware.test.ts`, `lib/utils/__tests__/tracked-times.test.ts` | the flight-status page read off REAL pages (`fixtures/flightstats/`) — arrived (all four times, the tail), airborne, scheduled, out of reach, no such flight, a page that is not it rejected; the flight-tracking page off REAL pages (`fixtures/flightaware/`) — twelve days of log, OFF / ON tracked, OUT / IN estimates, a take-off copied as a gate time never an OUT, an unknown ident; the two merged (recorded beats estimate); `flight/times` asking the local date the offset names, and only the tracking page past the status page's reach; what a tracked flight may be written: only arrived, only its own leg, only blanks, the date of its OUT, estimates marked |
| `lib/lookup/__tests__/flightview.test.ts` | a flight's own record read off REAL answers (`fixtures/flightview/`) — arrived (OFF, the belt, the inbound), in the air (its OUT, the arrival gate at SIN, the estimate), scheduled, a number flying two legs, no such flight, an answer that is not the record rejected; local times to UTC by each end's offset (the year across New Year); the onward check (number, origin and day); OFF recorded and OUT / IN only estimates. `composite.test.ts` runs `flight/gates` on them: the record over the boards at any airport, the gateway on a refusal, the onward by the paired return and by the board scan, the record alone when the trackers' list fails, and `flight/times` |
| `lib/lookup/__tests__/gate-turn.test.ts` | whose aeroplane it is off the gate, on Changi's REAL boards of 27 Dec 2026 (`fixtures/changi-boards-2026-12-27.json`): the flight after ours, the one at our gate, and every doubt that is no answer |
| `lib/lookup/__tests__/search-candidates.test.ts`, `lib/lookup/__tests__/composite.test.ts`, `app/api/lookup/__tests__/` | search candidates — airframe and live-flight hits, exact / begins / inside ranking, one row per tail, airport codes off the label; the composed `aircraft/candidates` asking the flight history only for a whole registration search missed, and `exact=1` answering 404 only when every source answered; the door's sign-in rule over both kinds of route; enrichment never taking a near miss |
| `lib/airports/__tests__/bundled-airports.test.ts`, `airport-search.test.ts` | the bundled airports where they are now, one IATA code one airport (VTZ apart), every zone known; an airport found by what a pilot calls it |
| `lib/airports/__tests__/code-changes.test.ts`, `lib/utils/parsers/shared/__tests__/airport-enricher.test.ts` | codes that moved between airports (VTZ) — the date rule, each end at its own instant, which stored flights the repair corrects, both airports bundled in one zone; the chain resolving a moved code through its airports and flagging a pool that disagrees |
| `lib/utils/__tests__/history-markers.test.ts` | overlay marker ordering — which dialog `history.back()` would actually take |
| `lib/utils/parsers/logten/__tests__/` | the LogTen Pro migration, run against REAL exports in `fixtures/` — value coercion, the three parsers, UTC-vs-local detection + conversion, duplicate detection, and the cross-file pass |
| `lib/ocr/__tests__/` | both OCR screenshot layouts from synthetic boxes, the engine's plumbing with stand-in models (boxes, CTC decode, the keypad never recognised), device-first routing with the server as the backstop, and SEVEN REAL MCDU PHOTOS (`fixtures/mcdu/`) — what the engine actually reads from each, on the server AND on the device, every slot checked; `OCR_ENGINE=1 pnpm test` runs the photos through the real server engine (`OCR_FIXTURE_WRITE=1` re-pins the reads) |
| `lib/briefing/__tests__/` | the MCDU INIT A / INIT B pages slot by slot off both real OFPs (INIT B's computed TRIP, TOW / LW and EXTRA green), NOTAM titles; NOTAM and INTAM text reflowed off the real package (`notam-text.test.ts` — the printer's line breaks joined, items / labels / rules kept, the title not repeated, no word ever lost, keywords marked); an alternate's TAF over its window (`alternate-wx.test.ts` — TEMPO TS a caution, below its own minima unsuitable, light rain unnamed); the company's BRIEFING PDF read off FOUR REAL packages (`fixtures/tr4*.pages.json`, `tr552-*`, `tr125-*` — two plans in one PDF, stepped levels, navaids on the route (`fixtures/tr4*.pages.json`, `tr552-*` — the PDFs' text lines, phone numbers and names redacted; TR552's route wraps onto a second line): sections, the flight, fuel, weights, alternates, SID/STAR, the nav log, OptiClimb, weather, every NOTAM (70 / 54) and INTAM, the owner's own journal card reproduced figure by figure, the FIR crossings; the NOTAM register — a re-issue under a new number or new dates is the same NOTAM, the flag never touched by an import, new / seen / flagged; preparing before the brief (`prep.test.ts` — the way out's bulletin read for the way back; the starting point the newest on the route before the flight, TR438 dressed as next week's with its lapsed NOTAMs dropped, the top up naming what a week changed and never the aeroplane or fuel); a REVISED plan over the one held (`revision.test.ts`, the real TR124 package holding OFP 3 on 9V-NCH and OFP 4 on 9V-NCA — every changed figure off both prints, a mis-read copy, an older PDF, what the import says); the OFP's aeroplane (`aircraft.test.ts` — a blank filled, a different one asked about and never written) |
| `lib/briefing/__tests__/note-layout.test.ts`, `note-places.test.ts` | a note laid out to read, on the owner's own notes: every piece where it says it is in the text, no word lost, the runway lit; notes by place — out, back, airport, the next flown first — and the search over them |
| `lib/pwa/__tests__/sw-assets.test.ts` | the service worker's own reading of the files a page names (`assetsOf`, run out of `sw.js`): a page's code under `app/(app)/`, `[id]` spelled as it is requested. `sw-push.test.ts`: the words shown, however they were sent |
| `lib/briefing/__tests__/plain.test.ts` | a bulletin in plain words, no figure of a real package lost; what it asks of the crew, never a list of what not to use without its NOT; a slot, opening hours, a runway's opening, a caution for the runway planned; an airport shut when the flight is now expected there |
| `lib/briefing/__tests__/note-typing.test.ts` | typing a note: the runways offered, pasted text; a line that may have lapsed; two of the pilot's notes that disagree on one SID; a frequency kept on another route, flown either way |
| `lib/briefing/__tests__/another-day.test.ts` | another day's package and whose flight it prepares, what there is on one runway, the descent where the filed steps begin, the call after take-off |
| `lib/briefing/__tests__/note-lines.test.ts`, `brief-pages.test.ts` | a note as lines and back to the character, a line split, joined, numbered, pasted, added for a runway; the flight as a picture off the real packages (FIRs, levels, fuel), which page is wanted when, a step whose points have no level printed, taxi routes and the taxiways closed (a run of them, a part, and when), OptiClimb against the TOW |
| `lib/briefing/__tests__/runway-notes.test.ts`, `share-notes.test.ts` | the owner's own route notes read by runway: every character kept, what is no runway, the note for one runway, a designator the OFP no longer plans, the same procedure from another route; notes as a message |
| `lib/utils/__tests__/leg-order.test.ts` | a leg late past the next one's schedule: first on the deck, in the duty, on the timeline and in the list, and the leg still to come in the FDP (13:00, not 9:55 of 10:15) |
| `lib/lookup/__tests__/live-times.test.ts` | each source read for what it records — the OUT off the status page, a take-off never one, an IN told from a landing over again; a flight still at the gate past its time; a REAL cancelled flight, and one source against another; an airport's delay at the stand |
| `lib/utils/dashboard/__tests__/estimated-in.test.ts`, `live-schedule.test.ts` | when each leg is expected: a guess is no delay (TR536 / TR537), a real one is never hidden, what a turn hands on; a flight retimed since the roster |
| `lib/briefing/__tests__/answers.test.ts` | the brief as ANSWERS off the real packages: EXTRA against the owner's photo of INIT B, the block the pilot sets, the fuel verdict; a NOTAM's schedule against the flight's time, Changi's weekly runway closures, what is picked and what is left out, what is shut for part of the time and when (TR134's Changsha), an airport passed on the way, the route's own airway named, INTAMs that name the flight; the package's SIGMETs over the route; frequencies along the plan; a TAF that does not reach the flight never read as clear; how long the engines will have been off; the hours a runway is shut, off every way the bulletins write them (Hong Kong's programme, over New Year), and which are shut with when each opens |
| `lib/utils/__tests__/flight-check.test.ts`, `lib/briefing/__tests__/leg-brief.test.ts` | what looks like a slip in a flight, each kind, and what is not one; a brief found by its leg when the OFP and the logbook number it differently (TR553 / TR533) |
| `lib/utils/__tests__/entry-type-back.test.ts` | a flight's type changed by a stray tap: every figure it took off comes back |
| `lib/utils/__tests__/flying-time.test.ts`, `as-logged.test.ts`, `auto-category-times.test.ts` | how long a flight takes (brief, taxi, route, block), made up or not, one array for all; what a flight open in its form still stands on; the hour categories the Auto-fill rules make, one rule for form and store |
| `lib/utils/__tests__/time-entry.test.ts`, `signer.test.ts` | a time by hand: where a blank one starts (the owner's late TR125), which comes next, four typed digits never a time that is not one; who is about to sign |
| `lib/utils/__tests__/signed-figures.test.ts` | what a signature was put to, and what is no longer that: a number typed over, a role, a time moved by more than two records differ by |
| `lib/signing/__tests__/signing.test.ts` | signing by link on the in-memory store: whose flights a link opens and no others, the lock after five wrong numbers, what the signer sees (never remarks), a flight corrected meanwhile shown again, one left unsigned, a send repeated after a lost answer, a drawing that is not one; one signed with changes kept off the flight, declined, what is no figure refused, what follows a change; what the pilot is told |
| `lib/alerts/__tests__/` | the aircraft not landed, off TR119 of 31 Dec 2026: told at the line, once, again only a quarter of an hour later still, then down; no answer never read as a landing; away from home; whose device, whose clock; an address that is not a browser's push service; what an iPad is sent, and for how long it waits; when the flight card says it (`alert-leg.test.ts`) |
| `lib/utils/__tests__/undo.test.ts` | each Undo — a NOW, a diversion, a cancelled duty — leaves the record as it was, every figure; a count pinned at 0 the night before still counts |
| `lib/utils/__tests__/haptics.test.ts`, `dashboard-aggregate.test.ts` | a press felt once, on the lift where the page may not vibrate yet, the pilot's level, the test; the 90-day recency, a type and an engine class however the tail is spelled |
| `lib/utils/__tests__/auto-fill-gaps.test.ts`, `recently-used.test.ts` | the hours an Auto-fill rule left blank beside ones it filled, and which it may never fill; recent = flown |
| `lib/utils/roster/__tests__/ground-duty.test.ts` | ground duties through the real pipeline: counted whole, no FDP, rested either side, one duty with a flight they run into, never twice with the logbook's; a flight cancelled after the report — outbound, return only, which sectors go, the release guessed only while fresh |
| `lib/utils/roster/__tests__/duty-times.test.ts`, `lib/briefing/__tests__/warm-up.test.ts` | the company's report and debrief by date (a duty before the change identical to the figure, one after it moved: report, FDP, table entry, timeline); the engine warm-up line, its minutes never made up |
| `lib/utils/roster/__tests__/note-choices.test.ts`, `lib/utils/__tests__/share-flight.test.ts` | what an import note offers (each choice by its values, a signed or locked flight never changed, nothing offered the app cannot do); a flight shared as text without other people's names; coordinates in both formats |
| `lib/utils/__tests__/diversion.test.ts`, `lib/utils/__tests__/experience.test.ts` | a diversion — where a flight was going kept, the leg on made from it, the duty with one more sector through the real pipeline, put back; the career's totals — hours brought forward on their type and never in a recent window, each window to the day, approaches by type, PIC U/S by the captain's signature, hours typed off a paper logbook, what would count twice |
| `lib/utils/export/__tests__/` | the logbook CSV — the hours named per the pilot's rules (P1 / P2 under CAAS, PIC / SIC under FAA), oldest first, binned entries out, a zero hour blank, a simulator with no PF or role, quoting, a formula kept as text, the BOM and CRLF |
| `lib/settings/__tests__/` | per-user settings — flat sparse fields, only moved keys written, the legacy carry-up seeding only non-default choices the account lacks, theme kept off the record |
| `lib/utils/roster/__tests__/discretion.test.ts` | the commander's discretion on the owner's own 23 Dec (12:19 of 12:15): a breach until recorded, an extension on any of its flights, 3:00 and no more, in the air, a reduced rest, where it is kept, the report's text |
| `lib/utils/roster/__tests__/accepted-duty.test.ts`, `lib/utils/__tests__/add-to-roster.test.ts` | a duty accepted by phone: its sectors guessed, chained and numbered, the company's code for its hours, the report kept; through the real stores — the swap, its undo, nothing written over a flown duty, the next roster's copy taking its place |
| `lib/utils/roster/__tests__/stand-down.test.ts`, `lib/utils/__tests__/sector-picks.test.ts`, `calendar-period.test.ts` | leave onto a rostered day, on the owner's own roster: the day at HOME, a trip taken whole, never a sector flown, signed or locked; the company's codes by use; a standby's UTC date; a captain or aeroplane picked for one sector and which others are offered it, through the real stores; a calendar month or year, running and over, across New Year |
| `lib/utils/roster/__tests__/share-roster.test.ts` | the roster for home, word for word: home's clock and today, nights away (one that lands after midnight too), unknown days, no names |
| `lib/utils/__tests__/shown-time.test.ts` | a stored time and its day on the pilot's own clock, over midnight and New Year, the same with the phone in six zones; the logbook's rows and search by the day shown; a duty edited at home base's clock stored as it was; home base's clock against the zone's own rules back to 1970; that no source file asks the phone what zone it is in |
| `lib/utils/__tests__/logbook-search.test.ts`, `remarks.test.ts` | a search as a pilot asks it: places, approaches, what is unsigned, a day of the month, exact before contained, the hours found; the app's own bookkeeping left out of remarks |
| `lib/utils/__tests__/station-local.test.ts`, `flight-history.test.ts`, `lib/utils/roster/__tests__/free-days.test.ts` | a report on the clock and day of where it is; what the logbook says of an airport and an aeroplane; the days off before a document goes |
| `lib/utils/export/__tests__/logbook-pdf.test.ts` | the printed logbook READ BACK by a PDF reader: totals carried from page to page, hours brought forward, a part printed, what is not an entry, the columns, signatures |
| `lib/runways/__tests__/` | OurAirports' runways read off a REAL excerpt (`fixtures/runways-sample.csv`) — closed and non-ICAO rows left out, thresholds, displaced thresholds, the true heading off the thresholds; the refresh against a map (a conditional 304, only changed airports rewritten, a page that is not the file refused, the lock); the runways in use on Changi's three parallels — final, climb-out, roll, lined up, bound elsewhere, the 20-minute window; the runways an airport HAS (`ends.test.ts`); which there are settled from two sources on real rows of 27 Dec 2026 (`settle.test.ts` — Xi'an's three, Clark's 02/20, Coimbatore's length, Suvarnabhumi against Thailand's AIP, Semarang under WAHS) |
| `lib/utils/__tests__/elastic.test.ts` | the pull at the end of a page: ever harder, never past its most, nothing for a slow arrival |
| `lib/theme/__tests__/selected-contrast.test.ts` | the colours MIXED in globals.css, past the generator's own checks: the words on a selected thing, on a lit row, and the quiet ones on a raised surface, 4.5:1 in every palette and a sweep of custom ones |
| `lib/theme/__tests__/` | the palette generator — contrast and gamut for every preset in both modes and a sweep of custom seeds, and that globals.css carries the default palette exactly |
| `lib/utils/__tests__/`, `lib/sync/__tests__/`, `lib/db/.../__tests__/` | a computed `translate` read in px (`layout-rect.test.ts`), the airports list's slim rows — the listed fields exactly, enough for its search and code lookup (`airport-list-row.test.ts`), the bound on idle lookup answers (`swr-trim.test.ts`), a re-read list keeping its unchanged rows (`structural-share.test.ts`), which keys a sync re-reads (`refresh-keys.test.ts`), a changed flight patched into the list (`flight-sort.test.ts`), a currency's days left across a summer-time change (`currency-status.test.ts`), timers that stop while hidden (`visible-interval.test.ts`), the undo toast held under a finger and in the background (`undo-toast.test.ts`), when storage is tight (`lib/storage/__tests__/`), a stored date's UTC midnight read without a string parse (`utc-midnight.test.ts` — every day 1999–2032, and anything not a plain date answered as the parse answers it), which leg a photo of the times is for and whose times they are (`flight-to-complete.test.ts`, `photo-flight.test.ts` — the owner's 22 and 23 Dec), which day a flight's times fall on (`flight-day.test.ts` — a red-eye's schedule the evening before its date, the date following a typed OUT, every schedule × delay an OUT can have, the arrival's date), what a picked airport, aeroplane or crew card writes on a flight (`assign-to-flight.test.ts`), two writers on one record at once against a real IndexedDB (`write-races.test.ts`, on `fake-indexeddb`), the page cache a failed chunk drops, by the worker's own name (`chunk-recovery.test.ts`), the logbook search (squashed terms, routes, dates, the word fallback), the 90-day window, the recycle bin, sync compaction, conflict resolution, the canonical document shape + write modes, push batching, the sync triggers |
| `cloudflare-worker/__tests__/` | the FR24 gateway Worker — its normalizers (FR24 shapes → the app's), each lookup chain against stand-in upstreams (which source answers when another is challenged, 404 vs 502, failures never cached, `/raw` kept to FR24 hosts), the legacy passthroughs, the notifications' clock, and the probe's explore mode (`shapeOf`); `lib/airports/__tests__/` the browser's online lookup (the shared pool asked before the gateway, its offset dropped, a blank timezone derived) |
| `lib/sync/__tests__/pace.test.ts`, `lib/airports/__tests__/nearest-zone.test.ts`, `lib/utils/__tests__/user-agent.test.ts` | how much is sent at a time on a slow link; the timezone at a position off the airports on the device; which device a session is |
| `lib/sync/__tests__/devices.test.ts` | THREE DEVICES, one account, through the real client engine (an IndexedDB each) and the real `/api/sync`: random edits, bins, purges, lost requests, lost ANSWERS, clocks that are wrong — every device ends the same and no edit only one device made is lost. Seeded; `SYNC_FUZZ=200` runs more. A server that answers and cannot save keeps no edit from being counted and sent later. An iPad forty days in a drawer, and one whose link drops half way: it keeps what it has |
| `lib/db/__tests__/open-databases.test.ts` | the logbook opens whatever becomes of the airport database, which is made anew on the second launch it fails |
| `lib/import-undo/__tests__/import-undo.test.ts`, `lib/sync/__tests__/lost-values.test.ts`, `lib/backup/__tests__/due.test.ts`, `lib/ocr/__tests__/engine-address.test.ts` | an import taken back through the real stores, and what was done since left alone; which value lost between two devices is the pilot's to weigh; when a backup is due; the photo engine's version against its unversioned address |
| `lib/submissions/__tests__/submit.test.ts`, `lib/airports/__tests__/unknown-airports.test.ts`, `lib/db/stores/user/__tests__/favorite-airports.test.ts` | an aeroplane or airport added with no signal, sent later; an airport only another device knew; favourite airports on the account |
| `lib/backup/__tests__/` | the backup file and what putting it back adds and never does; `devices.test.ts` runs it through the real sync — a flight destroyed everywhere comes back, onto a new account too — and one route's notes written on two devices offline |
| `lib/db/stores/user/__tests__/housekeeping.test.ts`, `lib/briefing/__tests__/retention.test.ts` | what a launch lets go of, and what it never does |
| `lib/db/stores/user/__tests__/session-mirror.test.ts` | who is signed in on this device, long after the server was last reached |
| `lib/sync/server/__tests__/` | the server engine end to end — two devices pushing and pulling, deletions, stale pushes, paging, the migration — against an in-memory Mongo stand-in (`fake-mongo.ts`; it implements only the operators the engine sends) |

Tests that touch a parser must mock `@/lib/db` and
`lib/utils/parsers/shared/airport-enricher` — both reach for IndexedDB at
module scope. See `pdf-schedule-merge.test.ts` for the established stub set.

The synthetic-box OCR tests catch a **geometry** or mapping regression only.
The real-photo fixtures pin what the engines READ, and the photos are
committed at `OCR_MAX_SIDE` — run `OCR_ENGINE=1 pnpm test` before changing the
engine, a model or the image size. (The Time Summary layout still has only a
synthetic fixture.)

## Project Structure

```
app/                              # Next.js App Router
├── layout.tsx                    # Root layout (PWA setup, providers)
├── globals.css                   # Tailwind global styles
├── api/                          # API routes
│   ├── auth/                     #   Registration, login, passkey, session
│   ├── sync/                     #   Round-trip sync (route.ts), legacy bulk + per-collection
│   ├── ocr/                      #   Image OCR processing
│   ├── lookup/                   #   THE online-lookup door (Edge) + the shared pool
│   │   ├── [...path]/            #     Worker routes passed through + composed ones
│   │   └── pool/                 #     aircraft/ + airport/ — MongoDB pool (Node)
│   ├── submissions/              #   User-submitted reference data
│   │   ├── aircraft/             #     Custom aircraft → enrichment
│   │   └── airport/              #     Custom airport → enrichment
│   ├── enrichment/               #   Background enrichment pipeline
│   │   └── batch/                #     Cron-triggered batch enrichment
│   └── timezone/                 #   Coordinate → timezone lookup
├── sign/                         # Where a captain with no account checks and signs flights
└── (app)/                        # Authenticated app pages (route group)
    ├── layout.tsx                #   App layout with nav
    ├── logbook/                  #   Main flight logbook
    ├── flights/[id]/             #   Flight detail & editing
    ├── aircraft/                 #   Aircraft management
    ├── airports/                 #   Airport reference
    ├── crew/                     #   Personnel management
    ├── notes/                    #   The pilot's route and airport notes, by place
    ├── roster/                   #   Schedule management
    ├── summary/                  #   What was flown: a period, and in all (lib/utils/experience.ts)
    ├── currencies/               #   Certificate tracking
    ├── discrepancies/            #   Pilot-vs-company comparisons + import notes
    ├── recently-deleted/         #   Deleted records, restorable for 30 days
    └── fdp/                      #   Flight Duty Period tracking

components/                       # React components
├── ui/                           # shadcn/ui base components
├── providers/                    # Context providers (auth, sync, theme)
├── flight-form/                  # Flight entry form components
├── roster/                       # Roster feature components
├── login/                        # Authentication UI
├── flight-list.tsx               # List view with search
├── logbook-calendar.tsx          # Calendar view
├── keep-alive-pages.tsx           # Persistent page shell (keeps heavy pages mounted)
├── desktop-layout.tsx            # Responsive app shell (sidebar + detail panel)
├── bottom-navbar.tsx             # Mobile navigation
├── aircraft-new-form.tsx         # New aircraft form (FR24 auto-populate)
├── airport-new-form.tsx          # New airport form (FR24 auto-populate)
├── aircraft-detail-panel.tsx     # Aircraft detail view (desktop panel)
├── airport-detail-panel.tsx      # Airport detail view (desktop panel)
├── nav-pill.tsx                  # Nav pill ↔ sidebar morph, the highlight, hold-and-slide, the tablet's sidebar
├── bottom-edge-blur.tsx          # Home-indicator darkening fade (iOS standalone)
├── service-worker-register.tsx   # SW registration
└── pwa-install-prompt.tsx        # PWA install prompts

hooks/                            # Custom React hooks
├── data/                         # Data fetching (useFlights, useAircraft, etc.)
├── auth/                         # Authentication hooks
├── sync/                         # Sync status hooks
├── use-detail-panel.tsx           # Detail panel state (keep-alive route aware)
├── use-page-active.tsx           # Active route context + usePageActive hook
└── use-is-desktop.ts             # Responsive breakpoint hook

lib/                              # Core utilities and services
├── db/                           # Database layer
│   ├── user-db.ts                #   Dexie schema & initialization
│   ├── reference-db.ts           #   Reference data DB (airports, aircraft, types)
│   └── stores/                   #   CRUD operations by collection
│       ├── user/                 #     flights.store, aircraft.store, etc.
│       │   └── crud-helpers.ts    #       Generic sync-aware CRUD (create/update/delete/upsertFromServer) shared by user stores
│       └── reference/            #     Reference data stores
│           ├── aircraft.store.ts #       Aircraft DB (FR24/MongoDB-synced + custom)
│           ├── airports.store.ts #       Airport reference data
│           └── aircraft-types.store.ts # ICAO DOC 8643 type designators
├── signing/                      # Flights sent to be signed by somebody with no account
├── submissions/                  # Client-side submission helpers
│   ├── submit.ts                 #   Aircraft/airport submissions, in the background
│   └── outbox.ts                 #   What could not go yet
├── sync/                         # Cloud sync engine
│   ├── sync-service.ts           #   Client orchestration (one round trip per cycle)
│   ├── sync-trigger-manager.ts   #   When to sync (lifecycle, debounce, poll, retry)
│   ├── schema.ts                 #   Canonical server document shape (shared)
│   ├── authorship.ts             #   Last-write-wins (shared client/server)
│   └── server/engine.ts          #   Server push/pull/migration (server-only)
├── auth/                         # Authentication
│   ├── server/                   #   Server-only (session, webauthn, totp)
│   └── shared/                   #   Shared utilities (cuid)
├── mongodb/                      # MongoDB client (connection pooling)
├── ocr/                          # OCR service & flight data extraction
├── theme/                        # Palettes: the generator (palette.ts) + applying/persisting one (apply.ts)
└── utils/                        # Utility functions
    ├── flight-calculations.ts    #   Time calculations
    ├── night-time.ts             #   Night time rules + the single per-minute night-time calculator (calculateNightTimeComplete)
    ├── time.ts                   #   Time formatting
    ├── aircraft-type-utils.ts    #   ICAO type code parsing & display
    ├── roster/                   #   FDP calculator, draft generator
    └── parsers/                  #   CSV schedule parsers

types/                            # TypeScript type definitions
├── entities/                     # Domain types (flight, aircraft, crew, roster)
│   ├── aircraft.types.ts         #   AircraftRecord, AircraftReference
│   ├── aircraft-type.types.ts    #   AircraftType (DOC 8643)
│   └── airport.types.ts          #   Airport entity with submission support
├── db/                           # Database schema types
├── sync/                         # Sync queue & conflict types
├── auth/                         # Session & WebAuthn types
└── api/                          # Request/response shapes

public/
├── offline.html                  # Last-resort offline page (the manifest is /api/manifest, served at /manifest.json)
├── sw.js                         # Service worker
├── airports.min.json             # Airport reference database
├── aircraft-types.json           # ICAO DOC 8643 type designators
└── models/                       # OCR ONNX models (~16MB)
```

## Architecture

### Offline-First with Dual Database

All user data is stored locally in **IndexedDB via Dexie** and synced to **MongoDB** when online. This means:

- Data hooks read from Dexie first, not the server
- Mutations write to Dexie and enqueue a sync item
- The sync engine pushes the queue and pulls changes in **one round trip**
  (`POST /api/sync`) — see "The Sync Protocol" below
- Conflicts are resolved **per FIELD, not per record** — see "Field-Level
  Sync" below. Whole-record last-write-wins (`lib/sync/authorship.ts`, one pure
  function both ends import) survives only for creates and for pushes from
  older builds
- Deletions: a user delete is a SOFT delete (an ordinary update); only a purge
  writes a tombstone, and the tombstone commits in the same transaction as the
  record's removal, so a deletion can never apply without one (which would
  resurrect the record on other devices)
- **An unsent edit is never let go of** (2 Jan 2027; it was "dead-lettered" after
  five failures, its queue row deleted and the record marked `error`, which
  nothing read: a server that answered and could not save for a minute cost the
  edit, under "Synced", and a sign-out wiped it unsaid). A failed row stays in the
  queue (`noteFailed`), so it is counted in the badge and the sign-out question
  and laid over what is pulled. What failed goes again in ever smaller company
  (`PUSH_TOGETHER`: 200, 20, 3, alone), after what has not (`nextToPush`), so one
  record the server cannot take holds up only itself; three batches failing in a
  row end the pushing, never the pull. `error` rows an earlier build left go back
  in the queue. Only a per-item `success:false`, or a 4xx on a batch of one,
  counts as a failure of the item's own
- **The fetch timeout covers the BODY** (`fetchWithTimeout`'s `read`). It used
  to be cleared when the headers arrived, so a connection dropping mid-body
  left `response.json()` pending forever: the cycle never settled, the Web
  Lock was never released and every later sync chained onto it
- **A purge carries the seq it saw the record BINNED at.** The server answers a
  purge of a record that is now LIVE and past that base with the record
  (`stale`), not a deletion — a device that had not caught up used to purge,
  everywhere, a flight another device had restored
- **A comparison's id is derived** (`mismatch:<flight>:<field>`), so a CREATE
  of a tombstoned discrepancy id is a new record: inserted, with the tombstone
  removed in the same commit. Random-id collections keep the rejection
- **One document per record, and the engine copes when there are two**
  (`newestCopies`). The `{userId, id}` unique index cannot be built while a
  collection holds a duplicate, and production carried two (two concurrent
  first pushes, no index to refuse the second). A write used to `replaceOne`
  whichever copy matched FIRST — the older one — and a purge's `deleteOne`
  left the other standing. Now the newest copy (highest `serverSeq`) is the
  record: a write replaces it by `_id` and deletes the superseded copies in the
  same commit, and a purge is a `deleteMany`. `ensureIndexes` removes the
  superseded copies (`collapseDuplicateCopies` — each delete pinned to the seq
  it read) and then builds the index

### The Sync Protocol (`/api/sync`, `lib/sync/`)

| | Where | What |
|---|---|---|
| request | `lib/sync/sync-service.ts` | `{ schemaVersion, items, cursors, tombSeq, since, knownSeq }` |
| server | `app/api/sync/route.ts` → `lib/sync/server/engine.ts` | push (one transaction per collection), then pull every collection |
| response | | `{ results, changes, cursors, tombSeq, hasMore, headSeq }` or `{ upToDate }` |

- **Everything is on ONE per-user monotonic counter** (`counters.seq`, reserved
  inside the write transaction). Records carry `serverSeq`; tombstones carry
  one too, so deletions ride the same cursor as records instead of a wall
  clock. Per-collection record cursors are keyset `(serverSeq, _id)`; deletions
  use `tombSeq`.
- **The cheap poll.** After a COMPLETE pull the client stores the seq head
  (`knownSeq`). A request with nothing to push and that `knownSeq` is answered
  `upToDate` after ONE `findOne` on the counter — no collection is queried. The
  head is read BEFORE the pull's queries, which is what makes storing it safe.
  Anything that reserves seqs outside a write transaction (the tombstone
  migration) must reserve and write in one transaction, or the head can run
  ahead of a row that isn't readable yet.
- **A pusher doesn't download its own write.** Records this request just wrote
  are left out of the pull payload while the cursor still advances past them
  (matched on the exact seq written, so a concurrent overwrite still arrives).
- **A stale push is answered with the winner** (`stale` + `record`), applied
  immediately rather than left for a pull that may already be past it.
- **Pulled changes are applied in BULK** — per collection one transaction,
  one `bulkGet`, LWW in memory (`selectServerWinners`), one `bulkPut`, one
  `bulkDelete`. A locally newer copy (an unpushed edit) is kept; a tie is
  re-applied, which repairs a drifted local copy.
- **Bounded both ways**: a push batch by count AND bytes (`takePushBatch` — a
  signed flight is tens of KB), a pull page by records AND bytes (Vercel caps a
  response at 4.5MB). Each always takes at least one item so an oversized
  record cannot stall a queue.
- **Sized to the link** (`SyncPace`, `lib/sync/pace.ts`, 27 Dec 2026). A request
  is given up after 30 seconds and the next was the same size: at 64 kbps
  (roaming data, slowed) two imported briefings, 335KB, were sent whole, given
  up and sent whole again, the day's OUT and IN waiting behind them. One not
  answered is followed by a quarter of it, in bytes pushed and records asked
  for, and it grows only as far as the last answer says the link has room for.
  Flights go first (`runCycle`).
- **The client heals itself.** Every cycle re-enqueues records marked
  `pending` with no queue row (`requeueOrphanedRecords` — a store writes the
  record and THEN enqueues, so a tab killed between the two used to lose the
  edit forever). The `SYNC_PROTOCOL` bump re-pulls everything once per device
  and sends what has no queue row behind it.
- **Tabs**: a Web Lock serialises sync across tabs (they share one queue) and a
  `BroadcastChannel` tells the other tabs their SWR caches are stale.
- `lastSyncTime` is the SERVER clock, advanced only on a clean drain (or an
  `upToDate`); it drives the 30-day `requiresFullResync` gate, because a
  tombstone expires after 30 days.

**The legacy routes stay** (`/api/sync/bulk`, `/api/sync/[collection]`) for an
installed PWA still on an older build; both go through the same engine, so
their writes are canonical too.

### Field-Level Sync (`lib/sync/changes.ts`)

Whole-record last-write-wins corrupts data in the most ordinary situation: a
device that has not caught up holds an OLD copy, the pilot edits one field on
it, the whole record goes up with a newer timestamp, and every field another
device changed in the meantime is reverted to the stale copy. So an edit is a
PATCH, not a record:

| | Client | Server |
|---|---|---|
| what changed | `updateEntity` diffs before/after → `changedFields`; a no-op edit writes nothing | applies ONLY those fields onto the stored document |
| against what | `baseSeq` — the record's `serverSeq` when the first collapsed edit was made | `fieldVersions` — `{seq, at, by}` per field, which write last changed it |
| conflict | — | the same field changed by ANOTHER device since `baseSeq`, to a different value |
| resolution | — | the later edit wins (`editTime`, capped 5 min past the server clock); the loser is written to `syncConflicts` (TTL 90 days) |

- A change since the base made by the SAME device is its own history, not a
  conflict — which is why each push result carries the new `serverSeq` and
  `reconcilePushedRecords` stores it.
- Queue rows UNION their fields when edits collapse, and keep the EARLIEST
  base (`addToSyncQueue`, `compactSyncQueue`). A create is a whole-record
  write; edits that collapse into a create row still accumulate fields, and
  once the create is confirmed the row becomes a field patch on the seq it
  landed at.
- **A pulled record is REBASED, not compared by clock** (`planLocalApply`): no
  pending edit → the server's copy, whatever the timestamps say (it came off a
  monotonic cursor, so it is newer than anything this device last saw); a
  pending field edit → the server's copy with those fields laid over it; a
  pending purge → not resurrected; a pending create or a dead-lettered
  (`error`) row → last-write-wins.
- When a push comes back MERGED (another device changed other fields), the
  record is returned and the device recomputes a flight's DERIVED times from
  the combined record (`recomputeMergedFlights`) — A set IN while B set OUT, and
  each computed block time from half the picture. `manualOverrides` are
  respected, and simulators and signed or locked flights skipped, like every other recalculation pass.
- Arrays and objects (`approaches`, `additionalCrew`, `signature`,
  `importDecisions`) are ONE field each: two devices editing the same list
  concurrently is a conflict, not an element merge. EXCEPT the pilot's NOTES
  (`mergeParts`, `lib/sync/merge-parts.ts`, 26 Dec 2026: a briefing note's
  procedures, frequencies and texts, a crew card's comment): a SID typed on the
  phone and a STAR on the iPad, both offline, were one field, and one of them
  was lost. A contested note keeps both sides, row by row and line by line; the
  later edit's words win only where both wrote the same row. An EMPTY list or object
  counts as no value (`sameValue`), the same as `null`/`undefined`.
- **An edit FORM writes only what the user changed** (`lib/utils/form-patch.ts`).
  The flight form saved its whole copy of the flight, and after a pull that
  copy was stale — so an iPad with a flight open sent the phone's new OUT time
  and signature straight back, with nobody touching the iPad, and the server
  saw a genuine edit (diffed against the pulled row, based on the pulled seq).
  The form keeps a BASELINE, saves `formPatch(form, baseline)`, and follows
  the row underneath it with `rebaseForm` — every field the user has not
  touched is adopted into form and baseline alike. The crew form does the same.
  The flight form's baseline is the ROW as loaded plus the form's own DERIVED
  figures (`settledBaseline`, `FORM_DERIVED_FIELDS`), taken as the form
  settles — see "Every write is the pilot's, on the flight they mean".
- **A store write is ONE transaction** (`inOneWrite`, `crud-helpers.ts`, Dec
  2026): the read, the record and its queue row, over the table AND
  `syncQueue`. It was three steps, so two writers on one flight — NOW on the
  Flight Deck with the form open, a photo and a tracked time, two tabs — both
  read the same row and the second put back every field the first had written;
  five of the six races in `write-races.test.ts` failed on it. The device id
  is read before the transaction (another database) and the trigger notified
  after it. `upsertDerived`, `putManyWithSync`, `purgeEntity` and the queue's
  retry count are the same shape.
- **A queue row an edit collapsed into mid-push is REBASED** when that push
  is confirmed: the fields now on the server are dropped and its base moves to
  the seq the push landed at (`reconcilePushedRecords`). Re-sending them
  against the old base made another device's later edit look concurrent.
- **The queue is ordered by itself, not by the clock** (`nextStamp`, 25 Dec
  2026): a confirmed push clears the rows not NEWER than what it took, so an
  edit in the same millisecond, or after the phone's clock was set back on
  landing, went with them, unsent and unsaid. A row is always later than the
  one it follows.
- **A create whose ANSWER was lost is a patch the second time**
  (`isSameCreation`: the same id and `createdAt`): only the fields edited since
  it was made (`changedFields`, kept on a create). Sent whole, it took back
  what the iPad had added. `planLocalApply` lays them over a pulled copy alike.
- **A purge is always sent**, a pending create or not: "never synced" is only
  what this device has heard, and the record came back at the next pull.
- **A derived id made anew from base 0 is a creation** (`decidePush`): a NOTAM
  cleared a week after it lapsed and re-issued in the same words was refused
  and deleted again on the device — NEW for ever, its bookmark doing nothing.
- **An orphan is requeued as a field PATCH** of every field against its last
  seq, not a whole record — a stale copy with a newer `updatedAt` used to win
  every field by clock. Enqueueing is ONE transaction (read + write).
- **A full resync takes nothing away until all of it has arrived** (27 Dec
  2026). The tables were emptied first: an iPad opened after a month away on a
  link that then dropped held part of a logbook in place of an old one. Now the
  ids met are kept as they come (`syncMeta` "resync", across a closed app) and
  only at the end do the SYNCED rows the server did not send go
  (`sweepAfterResync`). Pending, dead-lettered and queued rows survive it, and a
  record pushed meanwhile counts as met: the server leaves it out of the pull of
  the request that pushed it.
- **Part of a logbook is never read as the whole** (`hasWholeLogbook`,
  `useWholeLogbook`): false while a first download or a full resync is under
  way. The first download covers the app and counts ("170 flights so far"),
  offers Try Again / Open Anyway once the server does not answer, and then stays
  as a notice (`FirstSyncSplash`; it gave up after 15 seconds, and a new phone at
  64 kbps read "No Flights Logged. Import your reports" while its flights came).
  The legality model has the logbook `unavailable: "download"`, the logbook opens
  at now only once it is whole, and an IMPORT is refused
  (`catchUpBeforeImport`): every flight still to come would have been added a
  second time. A device merely behind syncs first, 8 seconds at most.

**What lost is shown** (`lib/sync/lost-values.ts`, 2 Jan 2027): Discrepancies › To
Check › **Changed on Two Devices**, a card a field with both values, **Use the
Other** (Undo) or **Keep**, counted in the sidebar with the rest. Asked of
`/api/sync/conflicts` once a launch, twice a day, and when this device's own push
meets one (`CONFLICT_EVENT`). Only what a pilot types (`FIELDS`), still the value
that won, and not a note, where the merge keeps both. In two months of the owner's
use that is NOTHING (one conflict, a taxi note, nothing lost), which is why it has no
page of its own. What goes with a field goes back with it: a captain's card, an
airport's other code and offset, the role with PF.

### The Canonical Document Shape (`lib/sync/schema.ts`)

Every document in every synced collection has the SAME keys in the SAME order:
the envelope (`id, userId, schemaVersion, createdAt, updatedAt, deletedAt,
deviceId, serverSeq, syncedAt, fieldVersions`), then every field of the entity in declared
order, missing ones written as their default (`""`, `0`, `"00:00"`, `[]`, or
`null` for anything optional). Keys the table does not know are KEPT, at the
end — a newer build's field or unexamined legacy data, and dropping either is
data loss.

- The field tables are **`satisfies`-checked against the entity types** — add a
  field to `FlightLog` without adding it there and `tsc` fails.
- **`null` is stripped again on the way down** (`toWireRecord`), and so are
  the server-only keys (`syncedAt`, `schemaVersion`, `fieldVersions`), so a
  client sees exactly the shape it always has. That is safe for `deletedAt`: a pulled
  record REPLACES the local row whole.
- **Write modes** (`writeMode`): a client that declares the current
  `SYNC_SCHEMA_VERSION` sends complete entities, so its payload REPLACES the
  stored document — an omitted key is cleared, which `$set` never allowed. A
  client that declares nothing (an old build) is MERGED over the stored
  document, because it may not know a field a newer device wrote.
- **Migration is lazy and chunked** (`ensureCanonical`): each sync request
  rewrites up to 1000 of the user's documents and sequences their legacy
  tombstones, until the counter doc records the version. It does NOT bump
  `serverSeq` (content is unchanged), and each rewrite is filtered on the seq
  it read, so a push landing mid-migration is never overwritten.
- Bump `SYNC_SCHEMA_VERSION` when a field table changes in a way existing
  documents must be rewritten for — and ADDING a field is such a change. `pfRole`
  went into the personnel table after version 2 had already migrated, so not one
  stored crew card carried it until version 3.
- **One fact, one spelling** (`NORMALIZE`, v3). A field whose right value follows
  from another is settled on every write: a flight's `entryType` and
  `isSimulator` always agree and are never `null`, `isLocked` and a crew card's
  switches are booleans. Production held "an ordinary unlocked flight" three
  ways (`entryType` on 14 flights and `null` on 307; `isLocked` `false` on 250
  and `null` on 71), which every query on those fields had to know about.
- **One type per field, one way of saying nothing** (`conformField` in
  `canonicalizeDocument`, on every write). A field declared with a value is
  REQUIRED in that value's type and never `null` — a switch is `true`/`false`,
  a list `[]`, a time `"00:00"`; a field declared `opt(kind)` is OPTIONAL,
  `null` when unrecorded and of `kind` when recorded. Bare `null` (any type)
  is kept only where the type really varies (a comparison's two values, the
  sparse settings record). A wrong type is converted when unambiguous (`"true"`,
  `"90"`, `8`→`"8"`); otherwise the value goes to `schemaRejects` on the
  document and the field takes its default — set aside, never silently lost.
  Unknown keys are still kept: that is the room left for a future build.
  Audited 21 Oct 2026: production already held one type per field everywhere
  except the null switches v3 settles.
- **A key is only dropped by name** (`RETIRED_KEYS`). Unknown keys are kept,
  because one may be a newer build's field; `isDraft` (213 flights, all `false`,
  referenced nowhere) was checked dead first, then listed.

### Sync Triggers (`lib/sync/sync-trigger-manager.ts`)

| Trigger | Does |
|---|---|
| app opened, foregrounded, focused, back online, page restored | sync now (coalesced within 2s) |
| a local edit | push after 1.5s quiet, never later than 8s |
| app visible + online | poll every 15s (the cheap `upToDate` request); once a minute while no server answers (`pollUnreachableMs`) |
| a failed cycle with work left | retry, 5s doubling to 5min; the poll goes on meanwhile, once a minute, so the other device's changes do not wait |
| app hidden / `pagehide` / unload | keepalive flush (push only, under the 64KB keepalive cap) |

**No trigger looks at the local queue.** The old manager returned "no sync
needed" whenever THIS device had nothing to push — so foreground, focus,
online and the periodic check never pulled another device's edits, and the
only unconditional pull was the one at login. That is why logging in again was
the reliable way to catch up. `sync-triggers.test.ts` pins it.

**A failed cycle says so** (`SyncStatus` `"error"`). The status was
`online` / `offline` / `syncing`, and a cycle that ended `ok: false` while
online — the server answering 5xx, a session that could not be renewed, an
item rejected — fell straight back to `online`: a green cloud over edits that
were not reaching the server. It now ends in `error` (a solid amber rim on the
bar and "!" on the sidebar button — see "Sync status lives in the bar's edge")
until the next clean cycle. A cycle that
stopped at the round cap is `partial`, unfinished rather than failed, and
stays `online`.

**A server that does not answer is Offline until it does** (`outOfReach`, 27 Dec
2026): on a network with nothing behind it (hotel Wi-Fi) each try took its 30
seconds, so with an edit waiting the bar said "Syncing…" for a whole layover. The
strip in the sidebar can still be tapped, and says "Syncing…" from the tap. The
count of what waits follows each edit (`onLocalEdit`), sent or not.

The "syncing" status is only raised for real work (a push, a first pull, or a
poll that came back with changes), and `onDataChanged` only fires when
something changed — a poll every 15s must not flash the indicator or refresh
every cache.

A sync requested WHILE one is running (an edit during the initial sync) gets
ONE shared follow-up run when it finishes (`fullSync`'s `followUp`). Returning
the running sync's promise instead left the edit for the next poll, because
that run had already read the queue.

**A flight with no times is only "not logged" as far as THIS device knows**
(`lib/sync/last-heard.ts`, 29 Dec 2026: an iPad with no Wi-Fi in Xi'an said it of
TR134, logged on the phone eleven hours before). Nor can it be assumed to be
logged elsewhere (the owner: "it could be that it is indeed not logged"). So where
the device has not synced since the flight was due in (`useUnheardSince`), it says
"not logged here" (the leg, the logbook card, the currency row) and "Log TR134's IN
or sync", with Last Synced on the duty card. Synced since, "not logged" as before.

**Signing out pushes first and asks before discarding.** Both sign-out paths
on the account page revoked the session and THEN ran the pre-logout sync, which
then got a 401 — so every unsynced edit was wiped with the local data, online
or not. `confirmUnsyncedLoss` pushes while the session still works
(`flushBeforeSignOut`) and confirms if anything is left. It is a confirmation
because the loss has no undo. It then signs out with `logout({ skipSync: true })`
(the session is already revoked, so a second sync would only meet a 401), and
`logout` waits for an in-flight cycle (`syncService.whenIdle`) before wiping —
or that cycle wrote the previous user's records back into the wiped tables.
"Sign out of all devices" refuses offline and requires the revoke to succeed:
it exists for a LOST device, and swallowing the failure signed out only this one.

**A sign-out answers the TAP, and its push is bounded.** The button said
nothing until `flushBeforeSignOut` came back, and that is a full cycle — on a
phone a round trip to the server and the reference pull, or a wait behind
another tab's cross-tab lock — so on device the tap read as a sign-out that did
not work. The label turns to "Signing out…" on the tap, and the push is raced
against 8s (`flushBeforeSignOut(maxWaitMs)`): past it the queue is counted as it
stands, which can only OVER-count (the confirmation asks about rows the running
cycle may yet deliver), and `logout` still waits for that cycle before wiping.
A failure says so (`appAlert`) rather than leaving the button as it was.

**Live multi-device test** — `scripts/sync-live-test/` drives the real app in
separate browser profiles against a real MongoDB replica set (README there).
It is what found the trigger gating, the stale-device overwrite, the logout
loss and the airport-seed stall; run it after changing anything here.

**Initialization is auth-driven, not mount-driven.** `SyncProvider`
(`components/providers/sync-provider.tsx`) is mounted by the signed-in
`(app)` layout (since Dec 2026 — it was the root's, and the sign-in page loaded
the engine for nothing). It mounts as the app does after a sign-in, and its
unmount on leaving for the sign-in page destroys the triggers. It watches
`useAuth().user`: when `userId` becomes non-null — on a boot-with-session **or
any later login** — it calls `initializeTriggers()` and runs an initial
`fullSync()`; when `userId` goes null (logout) it tears the triggers down so the
next login re-initializes cleanly. A `syncedUserId` ref ensures this fires only
on a real user transition (a callsign change or silent reauth keeps the same
`userId`, so it does not resync). Do **not** revert this to a one-shot
`getUserSession()` check at mount — that skips the initial sync *and the
triggers* whenever the app is cold-opened logged-out and the user then logs in
(only the manual sync button worked).

**Per-collection dispatch** (delete + normalize for the server's records) goes
through the single `COLLECTION_HANDLERS` registry in `sync-service.ts`, keyed by
the closed `SyncCollection` union — add a collection in one compile-checked
place (and its field table in `lib/sync/schema.ts`), not in parallel
switch/if-else chains.

**`SyncProvider` is the ONE `onDataChanged` → `refreshAllData` subscriber.**
The dashboard and the logbook each had their own as well, and both of those
pages are keep-alive — permanently mounted once visited — so a single sync
cycle ran the entire cache refresh three times over, which is three full reads
of every table plus the re-renders each one triggers. A page that needs its own
data back after a background pull gets it from the shared refresh; a page that
needs it on RE-ACTIVATION uses `usePageActive`'s callback, which is a different
trigger — and runs the re-read through `whenIdle` (`lib/utils/idle.ts`), never
inside the tab switch: the logbook's was a read of every flight, a deep compare
and a render on the frame the page was meant to appear in, and the dashboard's
was `refreshAllData`, i.e. every table.

After a sync it is `refreshChangedData(changed, ids)`: only the lists of
the collections the sync wrote, the flight list PATCHED with the rows it
names, every key not tied to one collection as before (`keyNeedsRefresh`) —
a full `refreshAllData` only when what changed is not known (a full resync,
an older build in another tab).

`refreshAllData` (`hooks/data/use-db.ts`) also **coalesces**: concurrent callers
share one in-flight pass, so a provider refresh landing on the same tick as a
page's re-activation refresh is still one pass. And it revalidates by **key
filter** (`key.startsWith("idb:")`), not a hardcoded list — the old four-key
version never touched the schedule, currency or discrepancy caches, so those
pages showed pre-sync numbers until they remounted. Every SWR key in
`hooks/data/` carries the `idb:` prefix, including derived ones
(`idb:discrepancies:counts`, `idb:schedule:<from>:<to>`); keep it that way.


### Authentication Flow

1. **Registration**: Create callsign → server issues WebAuthn challenge (stores `userId`/`callsign`/`totpSecret` on the challenge doc with `type: "registration"`) → register passkey → `register/complete` consumes the challenge and creates the user from the **server-authored** values (it does not trust client-supplied `userId`/`callsign`/`totpSecret`) → setup TOTP
2. **Login**: server issues WebAuthn challenge → passkey assertion is **cryptographically verified** server-side via `verifyAuthenticationResponse` (challenge binding in `clientDataJSON` + signature against the stored public key + ceremony type) → optional TOTP → session cookie
3. **Silent reauth**: On page load, checks session → if expired, attempts passkey silent auth (same server-side verification)

**Auth security invariants (do not regress):**
- Every passkey login **must** call `verifyAuthenticationResponse` before issuing a session — never trust a `credential.id` lookup alone (credential IDs are not secret). `register/complete` and `register/add-passkey` likewise bind the attestation by checking `clientDataJSON.type === "webauthn.create"` and a matching challenge.
- Challenges are **single-use**: consume them with `findOneAndDelete` (type + expiry checked) so they can't be replayed.
- The WebAuthn signature counter is enforced as strictly-increasing **only when a counter is in use** (either side non-zero) — synced/platform passkeys report `signCount 0` permanently and must not be locked out on their second use.
- TOTP is **single-use**: verify with `verifyTOTPWithCounter` and reject any code whose time-step `counter <= auth.lastTotpCounter` (shared across the TOTP login and callsign-change endpoints). Compare codes in constant time.
- TOTP bookkeeping is **atomic** (`lib/auth/server/totp-attempts.ts`): `claimTotpCounter` is a conditional update only one request can win, and `recordTotpFailure` counts with `$inc`. Read-then-write let parallel guesses skip the 5-attempt lockout and one code log in twice. The callsign change shares the lockout.
- Login challenges are typed `"login"` and consumed only as that type.
- No route returns the session TOKEN in a body — it is the HttpOnly cookie's secret.
- **A session row stores the SHA-256 of the token, never the token**
  (`hashSessionToken`, in the row's `token` field so the unique index still
  holds). Look a row up with `sessionTokenFilter` and recognise the current one
  with `isSessionRowFor` — both also accept a row written before hashing, which
  `upgradeLegacySessionRow` rewrites to the hash on its first use.
- **A store error is not a missing session.** `validateSession` throws (`SessionStoreUnavailableError`) so the route answers 5xx; returning `null` turned a MongoDB cold start into a 401 the client read as "signed out". It also re-sets the cookie when it slides the session forward.

**A 401 during sync is a claim, not proof** (`handleSyncReauth`): the session
probe decides — `valid` retries, `unknown` changes nothing, only `invalid` marks
the session expired. A passkey ceremony is attempted only with live user
activation, and `silentReauth` shares ONE in-flight ceremony; from a background
poll it used to raise the passkey sheet repeatedly. The login page returns to
`/` when the session turns out to be fine, so a pilot sent there by a false
alarm is not left signing in again.

**A session on this device may be SOMEBODY ELSE'S** (27 Dec 2026, live on a real
server: a second pilot's sign-in turned back at "Discard unsynced changes?" left
its cookie, and on the next launch the first pilot's flight was pushed into the
second one's logbook). Three stops: every sync says whose logbook it is
(`userId`), and the server refuses it on another account's cookie (401); the
session check is "valid" only for this device's own pilot (`owner`,
`classifySessionResponse`); a sign-in turned back gives its session up
(`dropForeignSession`).

**No signal while the sign-in page is up opens the logbook** (`onOffline`): a
session found dead at the gate, then airplane mode, kept the brief behind a page
only the server can answer, until the app was killed.

**One device, one account's data.** `syncMeta.dataOwner` records whose data the
device holds. Signing in as a DIFFERENT account clears it first (asking if
anything is unsynced) — it used to push the first account's queued edits into
the second account and pull the second one from the first one's cursors. A
silent reauth answered by another account's passkey is ignored.

Sessions are stored in MongoDB (TTL on `expiresAt`, a BSON Date — `ensureIndexes` creates it; until it did, expired rows were never removed) and mirrored to IndexedDB. Cookies are HttpOnly + Secure + SameSite=Lax. Each session row also stores the request **`userAgent`** (set in `issueSession`) so the account page can label active sessions by device.

**The copy on the device never expires** (`getUserSession`, 27 Dec 2026). It
answered nothing, and deleted itself, 30 days after the server was last reached:
an iPad opened first in the air after a long leave got a sign-in page that needs
the network, with the whole logbook behind it; so did a phone whose clock jumped.
It says WHO; whether the session stands is the server's to say, asked as soon as
it can be reached (`checkSession`, `executeFullSync`).

**Session reactivity & resync interception** (`auth-provider.tsx`):
- A global **session monitor** revalidates `/api/auth/session` on focus, visibility, network-online, an `auth:unauthorized` event, and a slow interval, flipping a reactive **`sessionExpired`** flag so a session revoked elsewhere is reflected without a manual refresh. The route guard sends a logged-in-but-expired user through the custom login flow (keeping local data).
- The sync engine emits `auth:unauthorized` on any 401, and a **locally-expired** session attempts reauth (custom passkey flow) instead of a silent no-op — this is why a manual resync against a dead session now actually prompts re-auth. `ensureValidSession()` gates the manual sync button: it revalidates, runs passkey reauth if needed, and only then syncs. Do **not** restore the silent early-return on expiry.

**Step-up auth** (`lib/auth/server/step-up.ts`): sensitive account actions are gated behind a fresh passkey assertion. `GET /api/account/step-up` issues a user-bound single-use challenge; `verifyStepUpAssertion` verifies it with the same `verifyAuthenticationResponse` path (and advances the counter). Used to **reveal the TOTP seed/QR** (`/api/account/totp/reveal` — never served without it) so a user who lost their authenticator can re-add it, and as an **alternative to TOTP** for changing the callsign.

**Per-device passkeys:** each passkey stores the registering browser's opaque `deviceId` (`getOrCreateDeviceId`, sent on register/add-passkey). The account page uses it to show "Add passkey for this device" vs "This device already has a passkey" (instead of letting `navigator.credentials.create` throw `InvalidStateError` on a duplicate — which is also caught gracefully everywhere as a no-op).

**An iPad says it is one** (`isIPad`, `DEVICE_HEADER`, `lib/utils/user-agent.ts`,
27 Dec 2026): its user agent says Mac, so Active Sessions read "Safari on Mac".
The page sends it with the session check, and the row keeps it (`device`); a
passkey made on one is named for it. A browser Claude drives reads "Claude on
Linux".

### Shared Reference Data System

Aircraft and airport reference data is managed through a multi-tier lookup and enrichment pipeline:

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

**Lookup Chain (aircraft):**
1. Local IndexedDB (`referenceDb.aircraftDatabase`) — FR24 + custom + MongoDB-synced records in one unified table
2. The shared pool (`lookup.poolAircraft`, `/api/lookup/pool/aircraft`) — checks enriched submissions from other users
3. The door's `aircraft/candidates` (`lookup.aircraftCandidates`) — EDGE. It answers EVERY aircraft
   the text could be (`aircraftCandidates`, `lib/lookup/search-candidates.ts`),
   off the Worker's `/search`: airframe hits AND live flights flying a matching
   tail, exact first, then the registrations it begins, then those it is
   inside, each marked `exact`. The Worker's `/aircraft` chain keeps only
   `type: "aircraft"` hits, which is why "9VO" found nothing there while the
   search route listed many. When nothing is exact and the text could be a
   whole registration (5+ characters once the dash goes), the registration's
   flight history (`aircraft/flights`) is asked as well — search does not index
   every airframe. ONLY an exact candidate is ever taken without the pilot
   choosing it: the add-aircraft form and the aircraft page list the rest; the
   import enricher and the server enrichment ask with `exact=1`
   (`lookup.aircraftExact`), which answers that registration, 404 only when
   every source asked has answered, and 502 when one could not be asked
4. Manual entry (user types registration + type code)

**Lookup Chain (airport):**
1. Local IndexedDB (`referenceDb.airports`) — includes static + custom airports
2. Shared pool (`lookup.poolAirports`, `/api/lookup/pool/airport`, MongoDB,
   Node) — airports other users added; asked first, so they never cost a
   gateway call
3. The door's `airport` (`lookup.airport`, the Worker's chain) — EDGE. 2 and 3
   are one call from the browser, `lookupAirportOnline`
   (`lib/airports/online-lookup.ts`), which also derives a blank timezone
   through `/api/timezone`; `lookupAirportLive` is 3 alone, for the import
   enricher, which asks the pool for every code in one request
4. Manual entry (user types ICAO + details)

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

**A flight that has ARRIVED has its tracked times HELD BACK for the pilot to
confirm** (`lib/lookup/flightstats.ts`, `lib/utils/tracked-times.ts`,
`lib/lookup/fill-tracked-times.ts`). Nov 2026 they were WRITTEN into the
flight's blank times (the owner: "we can close the loop that the FDP has
indeed ended"); 22 Dec 2026 the owner: written as final they "defeat the
purpose of read times from photo as it will never appear" and cause
"downstream data issues" — "fr24 timings should not be automatically keyed
in … but muted … only after confirmation or change will the timings official
enter the flight form". So they go into `trackedTimes` ONLY; the Flight Deck
and the FDP lay them into a flight's blank times for themselves
(`withProvisionalTimes` / `useDeckFlights` — the duty closes, rest counts),
every other surface reads the record as logged. The trackers give a take-off
and a landing and nothing a few days on; a public flight-status page records
OUT, OFF, ON and IN once a flight has flown, with its aeroplane, and a
flight-tracking page its take-off and landing further back:

| | Rule |
|---|---|
| the status page (`flightstats.ts`) | `GET /v2/flight-details/<carrier>/<number>?year=&month=&date=` — the LOCAL date of the scheduled departure; no session; the page's own state in `window.__data` (`SingleFlightTracker.extendedData.schedule`: `actualGate*` = OUT / IN, `actualRunway*` = OFF / ON, UTC; the gate at each end; the tail). All four RECORDED. Reaches about THREE days back (then `flightTrackerOutOfDateRange`) |
| the tracking page (`flightaware.ts`) | `GET /live/flight/<ICAO callsign>` (`TGW561` — the IATA number is not recognised; the client resolves the designator off the airline list): the page's `trackpollBootstrap` state, the flight on show and its `activityLog`, about TWELVE days back. Its `takeoffTimes` / `landingTimes` `.actual` are TRACKED and agree with the status page to the minute; its GATE times are not — the "actual" gate departure is the take-off copied (dropped), the estimated OUT is the take-off less 30 minutes (replaced by the take-off less `TAXI_OUT_MIN`), the estimated IN the landing plus a taxi — so OUT / IN from it are ESTIMATES (`derived`). Its history permalinks (`/history/<UTC date of the schedule>/<scheduled OFF>Z/<dep>/<arr>` — the UTC date, not +1) reach further but answer a script challenge to anything not a browser: not used |
| both | read by name, never by position; a page without its state REJECTS — never read as "no flight". Pinned on real pages (`fixtures/flightstats/`, `fixtures/flightaware/`). Measured from a Vercel preview (`iad1`), 30 Nov 2026: the status page answers; the tracking page answers Vercel's servers **402**, so the door asks it directly and, on a refusal, through the gateway Worker's `/flight/track` (`trackedFlights`), which hands back the page's state as text for the app to parse — deployed 30 Nov 2026 (version 03e3bf36): the tracking page answers the Worker, and TR561 of 18 and 21 Nov came back landed with all four times through it (OUT / IN estimated) |
| route | the door's `flight/times?number=&date=&out=[&dep=][&tz=][&icao=]` (EDGE, composed, no-store): the status page within its reach (`tz`, the departure's offset in minutes, names the one local date; without it the dates either side), the tracking page when that has no IN or no longer reaches and `icao` is given; MERGED so a recorded time always beats an estimate (`mergeFlightTimes`); `pickFlightTimes` keeps the record from `dep` scheduled within 12h. 404 answered-and-none, 502 unreadable |
| gates | `flight/gates` asks the status page for a gate the trackers and boards leave blank at an end AWAY from Singapore (the owner: it "does at times provide useful gate number for non wsss airport"), within its reach; and, whatever the gates, for the OUT and the IN of a flight due out (`liveTimes`, below) |
| asked | `wantsTrackedTimes`: a flight or positioning sector with a number, no IN, not signed / locked / binned, due in (its scheduled IN less 30 min), within TWELVE days. By the sync provider at launch, every 5 min while the app is on screen and online, on coming back to it, and AT ONCE when the Flight Deck sees a leg of its duty land (`requestTrackedTimes`); each flight at most every 5 min, not for 6h after a 404 |
| held | only once the pages say it LANDED where this flight was going (`hasArrived`; a diverted flight is not), with OUT and IN, its ends matching, the OUT inside the actual-OUT window (`flight-day.ts`) and IN after it: all four into `FlightLog.trackedTimes` (schema 8 — each time, when, the UTC `date` of the OUT, which were ESTIMATES) through `updateFlight`, every device pulls it. The flight's OUT / OFF / ON / IN are NOT written; a blank registration is. Asked no more once a tracked IN is held |
| in force | `withProvisionalTimes` (one array per input array, the input itself when nothing is held, so memos key on identity): each BLANK time from the held one, the date of the tracked OUT where the OUT is one, a block and flight time where the record has none, `provisional` naming them. ONLY through `useDeckFlights` — the Flight Deck (`flight-dashboard.tsx`, its leg shows "TRK" for such an end), the FDP (`useFDPData`, the FDP page) |
| the form | a blank row shows the held time MUTED ("Tracked · not confirmed" / "Estimated · …"), its picker starts there; a row still equal to one WRITTEN by a build before 22 Dec 2026 (no `date` on what is held) says "Tracked · check" (`trackedStateOf`). A match since then is the pilot's own OUT and tracking agreeing, and says nothing. The photo row carries **Confirm** while any wait (`confirmTrackedPatch`: the blanks take the held times, `confirmedAt` ends every mark); a photo read the pilot checks also stamps `confirmedAt`. A logged time `TRACKED_AUDIT_MIN` (60) or more from the tracked one is said on its row, "Tracked 04:55 · 5:02 apart" (`trackedGap`) — never changed. An eCrew report later corrects them as company-owned times, as it would any |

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

**An IATA code is not an airport for all time** (`lib/airports/code-changes.ts`).
VTZ moved from Visakhapatnam's old airport (VOVZ) to Bhogapuram (VOVI) at 00:01
IST on 17 Aug 2026, and the company reports name airports by IATA only, so the
question is always "which airport was this code WHEN THE FLIGHT FLEW":

| | Rule |
|---|---|
| the table | `IATA_REASSIGNMENTS` — code, from/to ICAO, the UTC instant, a source. A new move goes here AND its new airport into `airports.min.json` (bump `AIRPORT_DATA_VERSION`); the test checks both airports are bundled, in one zone |
| lookup | `getAirportByIata(iata, atMs?)` answers a moved code with the airport it meant at `atMs` (now when omitted) — and with nothing if that airport is not on the device, never the other row carrying the code |
| imports | all three resolve each END of a sector at its own instant (`flightInstantMs`, `pickAirportAt`); the enrichment chain fetches every airport a moved code has meant, never the bare code. Times are converted on the first answer, which is why both sides of a move must share a zone |
| stored flights | `repairReassignedAirports` (each launch, in the background — after a data bump it waits for the reseed) moves a flight holding one of the code's airports, the wrong one for its date, through `updateFlight`, with that airport's offset and its night / day-night TO-LDG recalculated (pins respected). A SIGNED or LOCKED flight is never changed: it gets a Discrepancies note (`airport-code:<flight>:<side>`, once) that resolves itself when the flight is right |
| an undated move | the chain asks the shared pool about every code it answered LOCALLY, in the same request, and a pool that gives another airport is an import WARNING (`codeConflicts`) — reported, never applied |

Offsets are taken at the flight's instant everywhere a report is read (the
eCrew executor and logbook parser, LogTen via `offsetAt`): today's offset
converted a summer-time flight an hour out. The bundled file is fetched at
`/airports.min.json?v=<version>` — the service worker serves the bare URL
stale-while-revalidate, which stamped the new version on the OLD file.

**Enrichment Pipeline:**
- Custom aircraft/airports are submitted in the background to `/api/submissions/aircraft` or `/api/submissions/airport`; what cannot go (no signal) waits in an outbox on the device (`lib/submissions/outbox.ts`) and goes at the next launch or reconnection — it was dropped, so one typed in the air never reached the iPad
- An airport the logbook names and the device lacks (added by hand on another one) is asked for as an import asks, at launch and when a sync brings flights, at most hourly (`learnUnknownAirports`)
- Favourite AIRPORTS are the account's (`favoriteAirports`, schema 15), as aeroplanes' are; the mark on the table's row is a copy (`favorite-airports.ts`)
- Server attempts real-time enrichment (FR24 for aircraft, geo-tz for airports)
- Failed enrichments are retried by `/api/enrichment/batch` (cron; a widening
  1/2/4/8/16/32-day backoff, because an unknown tail is usually an aeroplane not
  yet delivered — it rehydrates when FR24 lists it) —
  scheduled daily in `vercel.json`. Vercel Cron sends **GET** with
  `Authorization: Bearer $CRON_SECRET`; the route took POST only and there was
  no `vercel.json`, so for months nothing retried (9V-TNL sat `pending` from
  June). A re-submitted registration that never enriched is also looked up
  again inline, at most hourly (`dueForRetry`)
- Enriched data is shared across all users via batch lookup API

**Form UX Pattern:**
- User enters registration (aircraft) or ICAO code (airport)
- Debounced search (500ms) checks: local DB → FR24
- If found: auto-populates all fields, hides manual input fields (transparent to user)
- If not found: reveals manual input fields for user entry
- Duplicate detection prevents re-adding existing records

**Key Functions:**
- `addCustomAircraftToDatabase(record)` — writes to unified IndexedDB table
- `getAircraftByRegistrationFromDB(reg)` — O(1) lookup via registration map
- `batchGetAircraftByRegistrations(regs)` — bulk lookup for CSV imports
- `submitAircraftToServer()` / `submitAirportToServer()` — background enrichment, kept until sent
- `searchAircraftTypes(query, limit)` — ICAO DOC 8643 type code search
- `normalizeRegistration(reg)` (`lib/utils/string.ts`) — the **single canonical**
  registration key: uppercases and strips **all** non-alphanumeric characters.
  Used identically on the client (local matching) and server (the
  `registrationNormalized` dedup key). Do not reintroduce per-file copies.
- `recalculateFlightFields()` — respects `manualOverrides`, won't overwrite user's manual entries

### Report Import Pipeline (schedule + crew logbook)

The company issues two PDF/CSV reports — a **Personal Crew Schedule Report**
and a **Crew Logbook Report** — and both land through one entry point
(`components/import/unified-import-button.tsx` — `useImportPicker`, the
picker; the pipeline behind it, `import-flow.tsx`, loads once files are
chosen). The picker lives on the **Import & Export page** (`/import`, a nav
destination and a tab choice — the owner, Nov 2026: imports and future exports
in a tab of their own, not an action button; below Settings in the sidebar):
ONE drop zone — drop files on it or tap it to choose them (`useImportPicker`'s
`take` / `open`) — that says what it reads, then Export as a card of its own:
**Logbook as CSV** (`lib/utils/export/logbook-csv.ts`, Dec 2026) — every live
entry OLDEST first, times in UTC, each hour category named as the pilot's
logbook rules name it (`TIME_CATEGORIES`: "P1" / "P2" under CAAS), the figures
as stored (nothing recomputed), a UTF-8 BOM and CRLF so a spreadsheet opens it
right, and a cell a spreadsheet would read as a formula kept as text
(`csvCell`). No list of briefings there (the owner: not the right place —
a briefing is reached from its flight). The logbook's header no longer carries an import button; its
empty state links to the page. Uploading both together
cross-hydrates them into one plan.

```
extractDocuments → parseScheduleCSV / parseLogbookV2 → crossHydrate
  → reconcileRoster (classify)  → review modal (consent) → executeRosterImport
```

**Matching is decided globally, never row-by-row**
(`lib/utils/roster/match-assign.ts`). Every plausible (sector, flight) pair is
scored `tier × 10000 + |Δout| + |Δin|` and claimed cheapest-first. The tier
keeps the precedence flight number → full route → arrival+reg → departure+reg;
the time distance compares actual-vs-actual AND scheduled-vs-scheduled and
takes whichever agrees better, so an unflown leg still pairs on its schedule.

**The crew logbook report, read afresh** (27 Dec 2026, the owner's own of nineteen
months, every cell checked: 379 rows, nothing misread; "Not all is true,
specifically day night landings"). What went wrong was round the reading:

| | Rule |
|---|---|
| day or night | the company's columns are filled in by hand: 48 of 148 takeoffs and 41 of 147 landings are on the wrong side of night by the recorded OFF and ON. The sun is asked at the WHEELS (`wheelsTimes`, `flight-calculations.ts`): OFF / ON where logged, else the gate time and a usual taxi (`TAXI_OUT_MIN` 15, `TAXI_IN_MIN` 6). At the gate, SGN's 1133 pushback was a day takeoff ten minutes after dusk, over a company figure that was right. Every recalculation, the flight form, the parser and the deck's Sun tile ask it so; flight time still falls back to OUT and IN. A flight's own OFF / ON beats the taxi in the reconciler (`judgedAtTheWheels`). An answer given before stands (`toLdgDecidedAt`) unless the company and the sun now AGREE against the logbook: that is another question |
| whose it is | it NAMES its subject over each page's rows, "9766 Lim Chin Yang (SIN-318-FO)" (`report-subject.ts`, both reports): a colleague's is refused, a new pilot's asked "Is this you?". It was thought to name nobody, and both went the other way |
| its totals | the last line ("Totals :") is what every row in it comes to; rows that do not add up to it are said (`printedTotals`) |
| a return to ramp | listed as a flight from BKK to BKK with no number: numbered off the flight that then went ("TR627R", `nameReturnsToRamp`), so it is block and nothing else. With none to go by, a row of THIS report of 30 minutes or less is one (`isReturnToRamp`); three hours at JHB is base training, and a circuit logged by hand is a flight |
| an aeroplane | "9VTNL" is the 9V-TNL the logbook has (`known-fleet.ts`) where nothing can be looked up, and the fleet is matched as aeroplanes, not as spelled: offline it added a second of each |
| what the parsers warn of | is SHOWN, in the finished import's dialog: times converted from another clock, a code that moved, rows missing. None ever was |

**Company Logbook** (Import & Export, `logbook-compare.ts`,
`components/import/company-logbook.tsx`): what the last report said is kept
(`recordLogbookRead`, per device) and read against the logbook AS IT STANDS:
block, takeoffs and landings by day and night side by side, then the flights
where day or night, who flew, or a time differs, each opening its flight, and
those only one of the two has. **Share for Crew Records** sends the day and night
corrections as text. A licence office compares the two books; the import had put
the company's right and said nothing (2 of 89 were on record).

A card in the review says what it would change, a day or night the company and the
sun agree on included, and a new captain's two names run onto a second line.

**A time not logged is `""`, not a missing field** (26 Dec 2026): read with `??`
it was compared with nothing, so a repeated route nobody had logged was paired by
list order off the crew logbook report. And after claiming cheapest-first, two
pairs are exchanged wherever that agrees better overall (squared, never one
already within ten minutes at both ends): on a day running more than half a
turnaround late the first row is nearer the SECOND leg's schedule.

**A roster's crew member is found by STAFF NUMBER** (`cardForMember`, 29 Dec
2026), whatever name is on the card; then only a card with no number yet that is
this name, the name cut, or its first two words. By name first, two captains of
one name were one card, and a hand-made "Tan" was renamed to the first Tan. A
seat that changes hands takes the new person's card or NONE, never the old
one's (`diffCrewSeat`).

**An airport changes whole** (`settleAirports`, `executor.ts`): the reconciler
compares IATA codes, and a report landing a flight somewhere else changed SIN
and left WSSS and its offset, which the Flight Deck, weather, brief and night
time go by. One nobody can look up is blank, never the airport it is not.

**The crew logbook report cuts a name at 20 letters** (`crew-resolver.ts`): the
pilot's own as well, or a captain with a long one is a stranger in their own
logbook and every sector goes in P2; and where two cards could be meant it names
neither, where it took the longer and changed a flight's captain for the other.

**A flight number matches on its digits, leading zeros dropped, unless two
IATA designators disagree** (`sameFlightNumber`): `TR0288` is `TR288`, and a
logged `SQ288` (positioned on another carrier) is not the report's `TR288`
however well the day lines up. An ICAO callsign or a bare number names no
carrier and is let through (`flight-number-match.test.ts`).

> Do **not** go back to "first unclaimed flight on this route". The crew
> logbook report has **no flight-number column**, so on a day that repeats a
> route (SIN→PEN→SIN→PEN→SIN) the answer then depends purely on the order the
> two lists happen to be in — every leg paired with the wrong one and the
> import proposed swapping all their times. `repeat-route-day.test.ts` pins the
> real 12-Jul case, both list orders, and the scheduled-only variant.

**Who owns which field** (`lib/utils/roster/classification.ts`):

| | Fields | Behaviour |
|---|---|---|
| SAFE — company owns | OOOI (`outTime`/`offTime`/`onTime`/`inTime`), `scheduledOut`/`In`, `blockTime`, `flightTime`, crew names/ids, flight number, ICAO, timezones | applied without asking; the company's recorded times ARE the record of when the aircraft moved |
| CRITICAL — the pilot's account | `pilotFlying`, `pilotRole`, day/night takeoffs + landings, IATA, reg, type, role times | consulted, and the difference is kept on the record |
| `TRACKED_FIELDS` | `pilotFlying`, `pilotRole`, day/night TO/LDG | written as a `Discrepancy` whichever way the user decided — a licence submission is checked against these |

**What a report never changes without asking** (Dec 2026 audit; and, 29 Dec, PF / PM
and the role on a flight still AHEAD: a P2 set by hand on tomorrow's leg went back to
PIC U/S with every upload): a SIGNED or
LOCKED flight, whatever its date and whichever bucket the field is in
(`edited_conflict`, reason `is_locked`); a sector with an OUT or IN on it —
"not flown yet" is dated today or later AND holds neither, where it was the
date alone, so today's flown leg took the report's figures as if still ahead;
and the aeroplane a flight ahead already names (`update_consult`). A flight
whose proposed changes were all turned down is not recalculated either, and
what is recalculated follows the pilot's Auto-fill switches. A CURRENCY takes a
report's expiry only (`currency-import.ts`): never its name, warning days or
switch, nothing with "Update From Schedule" off, nothing from an older report,
never a binned one, and never over a LATER date the pilot typed
(`lastUpdatedFrom: "manual"`): they have renewed it and the company's record
is behind — the next report used to put a renewed medical back to its old
date, unsaid (Dec 2026). What it did about each document is SAID
(`documentChange`): the old expiry struck through beside the new, "Added", or
"Yours kept · report has 31 Jan 27", in the finished import's dialog and under
Last Roster (`RosterRead.documents`); a first import, which adds them all,
lists none.

**The tick answers only for what is the pilot's** (`takenAnyway`,
`classification.ts`, 26 Dec 2026). A flight with a question on it (who flew, the
landings, the aeroplane) was one tick for everything, so keeping your PF threw
away the report's OUT, IN, block and crew too, and remembered them as turned
down: the owner's TR302 of 27 Jun 2025 lost its report time and relief pilot.

| The flight | Unticked, the report still writes |
|---|---|
| untouched since its import | every SAFE field; no landings yet on a flight nobody logged is a blank |
| the pilot's own remark, pins or edits on it | its BLANKS only (a block only with the times it is the block of) |
| signed or locked | nothing |

The card says which ("Taken either way: OUT, IN, Block Time"), and they count as
updated. A blank an earlier build remembered as turned down is offered again.
Your PF kept keeps the landings with it, your OUT or IN kept the block. The
report's "A320" is its family code, no correction to an A21N on the same
aeroplane (`saysNoMore`), and a registration is compared as an aeroplane, not as
spelled.

`detectEditReasons` runs **before** classification, so anything the user
authored (signature, remarks, manual overrides, edited-after-sync) routes to
`edited_conflict` regardless of which bucket the field is in.

**What a report asks before adding** (`needsAnswer`, `plan-summary.ts`, Dec
2026, the pilot's-day audit). A flight the pilot DELETED (still in the Bin —
`binnedCopyOf`: same date, number and route) came back with the next upload
as an ordinary `create`, often with no review opened at all, so a cancelled
sector returned unsaid. And an op carrying `timesUncertain` was withheld by
the plan but applied by the review dialog, whose own copy of the rule left
that out. Both are now the review's **Check** tab: unticked, saying why ("You
deleted this 2 days ago"), and an import that has any always opens the review.
`isAutoApplied` is the ONE rule for the plan and the dialog. Simulator
sessions and roster days still come back: there the report is the authority.

**A new roster is read for what it no longer SAYS** (`lib/utils/roster/roster-diff.ts`,
Dec 2026, the pilot's audit). Roster duties were only ever ADDED: a standby
the company turned into leave stayed beside it for good (production held four
such days), counted toward the limits and could be the deck's next duty; and
an OLDER report put back what a newer one had withdrawn.

| | Rule |
|---|---|
| the days a report speaks for | `PlannedImport.rosterDays`: every day of its range with a row that was READ, and the day after a flight row with none of its own (an overnight has one row). A day whose row could not be read is never concluded from (`speaksFor`) |
| a duty it drops | binned, when an import wrote it (a `duty:` id or a `reportAt`) and nobody has touched it since (`isReportsOwn`). One the pilot added, changed or restored stays |
| an older report | says nothing about a day a newer one has spoken for — `ScheduleEntry.reportAt` (schema 12), binned rows included, and the flights' `scheduleReportAt`; an entry from before the stamp speaks from its `importedAt` (November's report read again took off the sick leave of the 24th). Nor does it offer a flight a newer report brought for removal. A flight the newest one repeated UNCHANGED keeps the stamp of the one that last changed it, so for a schedule the last roster read here speaks for every day of its range too (`ReconcileInput.heard`, 29 Dec 2026): a report made in between put back what had been undone. The flights left alone are counted in the summary, never a note each |
| a flight ahead only an OLDER report has | on a day a newer one has spoken for it was swapped or dropped since: under Check, unticked, "A newer roster has changed this day" (`markSuperseded`, 27 Dec 2026: October's report, read again beside a new crew logbook, put TR124 and TR125 back on the 16th, and OPC 320 back to its old date). One it lists as FLOWN is a fact, however old. Whether a report is the older one is read off the synced stamps as well as this device's watermark (`newestScheduleReport`): a new phone or the iPad has none |
| a flight ahead it drops | offered under Remove already TICKED (`isWithdrawnFlight`: unflown, rostered by an earlier report, no parse error); anything else missing is the pilot's to tick |
| a simulator session ahead | moves to the report's date and time, or is binned when dropped; one already past is a logbook record and never moves |
| said | `rosterChanges`: each changed day, what stood there struck through beside what does now, in the finished import's dialog and kept on the Import page as **Last Roster** with when the report was generated (`recordRosterRead`). Only days inside what was held: a new month is a new roster, not a list of changes |

Simulator sessions are paired with the logged ones ALL TOGETHER
(`pairSimSessions`): codes first, start times for what is left. One at a time,
EBT1 took EBT2 a day later at the same hour for a copy of itself and binned
it. A session's date is shifted to UTC with its time, as a ground duty's is.

**What a report changed on a flight already held is SAID** (`flight-changes.ts`,
29 Dec 2026: an OUT went from 1153 to 1154 under "1 updated"). **Flights
Changed** in the finished import's dialog, kept under Last Roster: each time,
seat, relief pilot, cabin crew, number or registration written over, the old one
struck through. A blank filled is no change, nor what the pilot was asked.

**Decision memory** (`lib/utils/roster/import-decisions.ts`). `FlightLog.importDecisions`
records both directions per field — `declined` (a report value turned down) and
`replaced` (a user value an accepted change overwrote) — with a **90-day**
retention window (`IMPORT_DECISION_RETENTION_MS`), pruned on every write. The
reconciler filters a diff whose `field`+`to` matches a live `declined`, so
re-uploading the same report stops re-asking; a *different* proposed value
still surfaces. When a flight's only remaining differences are already-answered
ones the reconciler emits `skip_decided` carrying `RevertOption[]`, which the
review modal shows under "Earlier decisions".

**Report tracking** (`lib/utils/roster/report-tracking.ts`). Per-source
watermarks — `scheduleReportAt` / `logbookReportAt` — gate an older report from
regressing newer data. A cross-hydrated import contributes two streams and is
only skipped when BOTH are stale.

**Simulator sessions** (`lib/utils/roster/sim-sessions.ts`). Sim rows are
excluded from `sectors` and applied separately. Recognition is **structural**
(no route, no registration — what every version has always written) rather than
by `simSessionCode`, and matching accepts the code OR the start time, ±1 day for
the UTC-vs-local-base shift. Rows a previous build duplicated are collapsed on
the next import (earliest kept, rest deleted, counted in the summary).

> The old `date|simSessionCode` key only recognised sims written by a build that
> stored both fields, so a sim logged by an earlier build was invisible to the
> check and duplicated on **every** upload.

**Op kinds** (`ReconcilerOperation`): `create`, `skip_identical`,
`skip_decided`, `skip_stale_report`, `skip_non_airline`, `update_safe`,
`update_consult`, `update_conflict` (legacy), `edited_conflict`,
`delete_missing`. `plan-summary.ts` owns the default-acceptance set and the
summary counts — one definition, not a switch per call site.

**What else the schedule report carries** (Nov 2026, from the owner's
October report):

| | Rule |
|---|---|
| SO / SFO | a second officer (cruise relief) is read from the crew column and goes on the flight as a RELIEF PILOT, never into a seat; an SFO is a first officer |
| cabin crew (CL, CC, CIC …) | read from the same column (`parseCabinCrew`) onto the flight's `cabinCrew` (schema 6) — company-owned (SAFE), replaced whole when the report's list differs, carried through cross-hydration; NEVER a seat, a crew card or a logbook figure. The Flight Deck's flights card lists them |
| return to ramp ("627R", BKK-BKK) | its own sector: the flight number keeps its letter (and is never the same leg as the "627" after it — `sameFlightNumber`), and it carries BLOCK time only: `isReturnToRamp` (an R, one airport, no OFF/ON) keeps `airborneTimes` from turning its OUT/IN into flight time, a takeoff and a landing. The company's Block Hours count it; its Landings do not |
| Report times | the duty's REPORT as the company recorded it — moved when a delay is notified at the place of rest — is read off the column onto the duty's FIRST sector (`ParsedSector.reportTime` → `FlightLog.reportTime`, a company-owned SAFE field). Without it the duty was taken from the actual pushback: 51 minutes of October's duty went missing. A report later in the day than the sector's OUT is the evening before |
| Total Hours and Statistics | read (`readReportTotals`, by label — the PDF merges cells) into `plan.reportTotals` with the range it covers, and checked once the import is written, as at the day the report was generated (what it had ahead then is planned duty in its totals; as at today, October's read in December was 33 hours "short") (`checkReportTotals`: the logbook's own figures through `runFDPPipeline`), shown under the import's summary. Actual + planned: flown sectors at their actual times, the rest at their schedule. Duty = flight duties report → debrief + training days; Time Away = report → debrief per trip off base; Off Days = days off and leave; Flight / Training Days = local-base days a duty of that kind REPORTED on; Landings = sectors that went somewhere. A report is the plan after the day it was generated, so a difference after that is said as such, not called an error |

Known, owner's call: production holds the October EBT sessions at 4 hours
(an older build took the schedule row's 10:30–14:30), where the current
parser takes the Training Details window (09:30–15:30, 6 hours) and the
report's Duty Hours count the 6; a re-import does not move an existing
simulator entry's times, so that month's duty reads 4 hours short of the
report until they are changed.

**An import can be taken back** (`lib/import-undo/`, 2 Jan 2027): Undo in the
dialog it finished in, and **Undo Last Import** on the Import page for 14 days, on
the device that ran it.

| | Rule |
|---|---|
| what it did | READ off the tables before and after (`undoable`, `readChanges`), not reported by each writer, so a writer added later is covered. Rows another device wrote meanwhile are not it. Kept even where the import failed half way; one that changed nothing leaves the one before |
| put back | a field that still holds what the import wrote; what it binned; what it destroyed. A record it made is PURGED if nobody has touched it (binned, the same report read again would ask about every flight, "You deleted this"), with the seq it was last seen at, so one changed on another device comes back (`purgeEntity`'s `asSeen`) |
| left | whatever was changed since, a flight signed or locked since; counted in the toast ("2 changed since kept"). A crew card or aeroplane it made stays while a flight that stays names it |
| beside the records | the newest-report watermarks, Last Roster and the company's logbook as read (`IMPORT_META_KEYS`) |
| first | `catchUpBeforeImport`: what the other device did since is heard, so that it stands |

### LogTen Pro Migration (`lib/utils/parsers/logten/`)

A pilot arriving from LogTen Pro brings up to three tab-separated exports —
**Flights**, **Aircraft**, **Address Book** — and they are cross-dependent, so
they are parsed in that dependency order and the earlier results feed the
later:

```
Address Book ─▶ crew, which the flight rows' PIC/SIC columns resolve against
Aircraft ────▶ the fleet, which supplies a type for a flight row that has none
Flights ─────▶ the logbook
```

Any subset works. `parseLogtenExport` plans, `executeLogtenImport` writes, and
`UnifiedImportButton` routes to them off `detectReportType` — one import
button, because a second one in that header grows the action group into the
centred nav pill.

**It does NOT go through `reconcileRoster`.** That reconciler is for the
recurring eCrew import: it forces flight numbers into the `TR…` house style,
files anything else as `skip_non_airline`, and arbitrates field ownership
between a pilot and their company. A migration is the opposite situation — a
one-time bulk load of a logbook the pilot already owns outright, possibly
across several carriers — so the only question per row is "do I already have
this flight?" and the ops are `create` / `skip_duplicate` / `update_fill`.
`update_fill` only ever writes fields the existing record leaves **blank**.

**Everything is addressed by NAME, never by column index** (`header-map.ts`).
The Flights tab is ~280 columns and the set depends on which fields the user
enabled, LogTen ships two naming styles (`flight_totalTime` in the Flights tab,
`Aircraft ID` elsewhere), and the header itself is dirty — several columns
arrive with a leading space. Every name reduces to a key (lowercase,
alphanumerics only) and a field is looked up through aliases in both styles.
Duplicate labels are real: the Aircraft export has **two** "Notes" columns, so
the second keeps the bare key suffixed (`notes#2`) rather than being lost.

**The clock-time zone is DETECTED, not assumed** (`time-reference.ts`). LogTen
writes no marker — it exports whatever the app was set to display — and reading
local times as UTC files a whole logbook hours out, with night time, day/night
landings and FDP all computed off the wrong instants. The file already holds
the evidence: it records the out/in times AND the block time it derived from
them, and on a sector between two DIFFERENT timezones only one reading
reproduces that block time. The whole file votes. A single-timezone operation
gives it nothing, so the verdict comes back `assumed` and the review dialog
puts a UTC/Local switch in front of the pilot before anything is written — the
sample export is entirely inside UTC+8 and lands exactly there. Converting also
moves the **date** when the out time wraps (03:40 at UTC+8 is 19:40 the
previous day), and the app keys a flight on the UTC date of its out time.

**The pilot's own figures are pinned, not recomputed.** Everything LogTen
populated — night, the role times, day/night takeoffs and landings — is written
with a matching `manualOverrides` flag, so `recalculateFlightFields` fills in
only what the file left blank. The file IS their existing legal record;
recomputing night time from sun position would quietly restate totals they have
already certified. (`preserveSourceValues`, on by default.) The day/night
TO/LDG override is set only for a NON-ZERO count — a blank is LogTen not
recording the split, where the sun calculation is a better answer than a hard
zero.

The OOOI mapping is one-to-one, because LogTen keeps the four times in four
columns the way the app does:

| LogTen | app |
|---|---|
| `flight_actualDepartureTime` | `outTime` |
| `flight_takeoffTime` | `offTime` |
| `flight_landingTime` | `onTime` |
| `flight_actualArrivalTime` | `inTime` |
| `flight_totalTime` | `blockTime` (out→in) |
| `flight_duration` | `flightTime` (off→on) |
| `flight_pic`/`sic`/`p1us`/`dualReceived`/`dualGiven` | the role times, and `pilotRole` |
| `flight_selectedApproach1-10` | `approaches[]` — `"1;ILS;20R;WSSS"`, count first |

The seat comes from the role TIME column, not a capacity flag: LogTen fills
exactly one per flight and it is the column a licence authority reads. A
**simulator is recognised structurally** (no registration, no route), the same
rule the rest of the app uses — LogTen's `flight_type` is an unlabelled enum
index and `flight_simulator` is *blank* on the sim row of a real export, so
neither is safe to key on. Its duration goes to `simulatedInstrumentTime` with
`blockTime` left at 00:00, and the executor skips the recalculation pass for
sims outright, or the recomputed block would put the session into flight-hour
totals.

Two smaller rules that came straight off the real files: LogTen keeps
placeholder aircraft whose registration is literally **"New"** (skipped, and
reported rather than silently dropped), and it zero-pads numeric crew ids
(`00009766`), which would never match the unpadded form the eCrew reports
carry.

**No row can take down the import.** `values.ts` never throws — a corrupt cell
degrades to a blank and the row-level parser decides whether that blank is
fatal — and the plan carries `skipped` / `warnings` / `errors` separately, so a
file with a few bad lines still imports the rest. Only a file-level failure (no
header, no rows, no pilot profile) is fatal.

**The aircraft loop closes from either end.** Both files' registrations go
through the SHARED enrichment chain (local reference DB → server batch → FR24)
in one call, before either file is parsed — the same chain the schedule and
crew-logbook imports use. Which file arrives first does not matter:

| | what happens | what closes it |
|---|---|---|
| **Flights first** | the chain types each tail; anything it can't answer for is listed in `untypedRegistrations` and its flights import UNTYPED | importing the Aircraft export **back-tags** them (`backTagFlights` — only flights with a blank type) |
| **Aircraft first** | the chain types the fleet; an unresolvable tail is taken wholesale from the file AND seeded into the **reference** DB (`seedReferenceDatabase`) | a later flight import now resolves it LOCALLY, first step of the chain |

**A RESOLVED lookup outranks the file, on both the type and the registration's
spelling.** If the chain answers for 9V-SKU it knows that tail is an A388, and
a LogTen table pairing it with an A21N is stale data worth correcting. The file
supplies whatever the chain could not answer for. The one case this reads wrong
is a registration RE-ISSUED to a different type during a career — the lookup
describes the airframe flying under that mark today, not the one logged in 2011
— and `preferFileType` is the escape hatch for it. The canonical SPELLING
follows the lookup either way: that is punctuation, not a claim about the
aeroplane.

That spelling matters as much as the code. A LogTen user writes a tail however
they like — `9VSKU`, `9vnca`, `9V NCA` — and a flight card reading "9VSKU,
A21N" beside an aircraft list reading "9V-SKU, A388" is two different
aeroplanes as far as anyone can tell.

**`batchGetAircraftByRegistrations` resolves a dashless input to a DASHED
stored key**, which is what makes any of that work. A `bulkGet` matches the
primary key exactly; trying the input plus a dashless copy of it covers "input
has a dash, stored has none" and NOT the reverse — and the reverse is the
common case for a migrated logbook. Misses now fall back to one pass over the
table's PRIMARY KEYS (Dexie walks those off the index without deserialising a
record), matched on `normalizeRegistration`. `matchRegistrationKeys` is the
pure half, so the rule is tested without IndexedDB.

**A soft-deleted reference aircraft must not answer a lookup — or a search.**
`searchAircraftFromDB` walked every row and showed a binned aircraft in the
aircraft page's search, where tapping it opened nothing (the list it is
selected from leaves it out). Neither the
single nor the batch lookup filtered `deletedAt`, so a deleted aircraft read as
a live local hit: it stayed invisible in the list AND the enrichment chain
never asked the network for it again, which made it impossible to re-import.

LogTen's per-airframe detail (serial number, operator, owner, year, notes) has
nowhere to go in the app's `Aircraft`, so the type carries five OPTIONAL,
non-indexed fields for it — no Dexie migration, and nothing is populated unless
a source supplies it. `normalizeAircraftFromServer` had to stop being an
explicit allowlist for them to survive a round trip (the same trap
`normalizeFlightFromServer` was rebuilt to avoid).

### The backup file (`lib/backup/`, 26 Dec 2026)

The server runs on MongoDB's free tier, which keeps NO backups, and neither the
CSV nor the PDF brings back a signature, a crew card or a route's notes.
**Full Backup** (Import & Export › Export) saves
everything as one JSON file (`makeBackup`: live records, less the sync's
bookkeeping). When is the account's (`backupAt`, schema 17: it was each
device's). Ninety days on, or with twenty flights and none ever made (`backupDue`),
its row is amber and Import & Export has an amber dot in the sidebar; nothing else
asks. Dropped on the import zone it is put back:

| | Rule |
|---|---|
| adds | only what is missing, under its own id, after `appConfirm` has said what ("Adds 20 flights, 3 crew cards"). Nothing here is changed; what differs is counted and stays, what is in the Bin stays there |
| not twice | the same flight, aeroplane, captain or document under another id is not added, and what pointed at it points at the one here; a roster day that says something else by now is left; one card stays the pilot's own |
| filled | a note since emptied (a note is in no Bin) and a setting never made here |
| destroyed | a purged id is refused by the server for 30 days: a restored row carries `restored` on its queue item, and `decidePush` inserts it over the tombstone |
| refused | on a device that has never finished a sync (`readyRestore`: `knownSeq`, or `getLastSyncTime` on an account with nothing in it); a file cut short, or from a newer version |

### Briefing Packages — the company's OFP + NOTAM PDF (`lib/briefing/`, Nov 2026)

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

### The Pilot's Seat (`lib/utils/roster/pilot-role.ts`)

What a pilot logs follows from ONE fact about them — are they a captain — and
it is a USER SETTING: **Settings › Logging** (synced, so every device logs the
same way). The "This is me" crew card is where it lived before; each value the
settings leave unset (null) still falls back to the card
(`withLoggingPreferences`), and the card's own Logging section is now a link
to Settings. Everything that decides a role reads the card THROUGH the settings
— `getLoggingProfile()` for the stores, `withLoggingPreferences(card,
preferences.logging)` in the flight form:

| seat | monitoring | flying |
|---|---|---|
| captain | PIC | PIC |
| first officer | SIC | SIC, or PICUS (**When pilot flying, log as**) — never PICUS unless the pilot chose it |

A captain is PIC whoever has the controls; a first officer is never PIC.
PICUS is co-pilot duties performed as PIC under the PIC's supervision, and is
creditable only where the authority accepts the operator's supervision method
(EASA states also want each entry countersigned) — so it is the pilot's own
convention, never the default.

- New flights (`useCreateFlight`) start in the seat's role with the pilot
  written into that crew seat as "Self". With no seat on the card, the most
  recent real flight's role is the fallback.
- The flight form's **Pilot Flying** switch carries the role with it
  (`reconcilePilotRole`): PICUS falls back to SIC when monitoring, a plain SIC
  is promoted to the card's convention when flying, PIC never moves.
- Imports read the same card (`nonPicPfRoleOf`, `seatOf`). The old Settings ›
  Import Defaults section is gone; its stored value is only a fallback for a
  card that never set its own.
- The seat is stored as `defaultPIC`/`defaultSIC` on the SELF card only — on
  anyone else's card those toggles never did anything and are no longer shown.
  `seatOf` falls back to the card's `roles` for profiles created by an import.
- **The convention is DATED** (`pfRoleFrom`, **PICUS from** on the card). PICUS
  is creditable only from the pilot's check-out, so a leg flown before it is
  SIC whatever the card says today. Every caller resolves the convention FOR
  THE FLIGHT'S DATE (`nonPicPfRoleOf(card, fallback, date)` / `pfRoleOn`) —
  new flights, the PF switch, both imports.
- **A schedule report carries no PF/PM, and its sectors are created PF** —
  so the role follows the convention for the leg's date
  (`importedSectorRole`), never the seat alone. It took the seat alone, and
  every rostered leg of a first officer who logs PICUS came in "PF, P2". A
  re-import offers to put such a flight right, judging the role against the
  PF the flight already holds (the report has none to offer).
- **An import keeps PF and role a PAIR.** Audited against the owner's eCrew
  report, 13 flights carried a role that contradicted their own PF/PM: a PF/PM
  change turned down at one import was remembered and withheld at the next,
  but the role change that came WITH it was not, so it went through alone and
  left a PM leg logged PICUS. The reconciler now withholds the role half with
  the PF half, judges the role against the PF the flight KEEPS, and offers
  `settledRole`'s correction on a flight whose PF already agrees with the
  report (PM + PICUS, a flown SIC leg for a pilot who logs PICUS, PICUS before
  the check-out). A one-off PICUS by a pilot whose convention is SIC is theirs.

### Logbook Rules — what the hours are called (`lib/utils/logbook-rules.ts`)

The same hour is named differently by each authority — FAA "Dual given" is
CAAS "Instructor", FAA "SIC" is CAAS "P2" — so the pilot picks the rules they
log under (**Settings › Logging › Logbook rules**; synced, default CAAS) and
every screen that names a category reads ONE table, `TIME_CATEGORIES`:

| Column | What it holds |
|---|---|
| `field` | the STORED time field — changing the rules never changes a logged figure, only its name |
| `names` | per authority: the column `label`, the role `designation` where it differs (CAAS P/UT → the Dual column), a `note` that always shows (CAAS PIC U/S "Counts in P1 once the PIC certifies it"), and the `full` name. The flight form's TIME rows show the label and the `note` ONLY — the other authorities' names and the `full` definition put a second line under all thirteen rows, and the one rule that matters read as more of the same |
| `autoFill` | the Settings › Auto-fill switch that fills it — the switch list and the dashboard's totals map are both derived from the table |
| `recognisedBy` | the authorities whose logbook keeps it; the flight form offers any other only once it holds time (`showsCategory`), so nothing logged is ever hidden |

**CAAS is transcribed from SASP Part 1 Appendix B** (Issue 9, Amendment 8):
Case A PIC → the **P1** column; B co-pilot doing PIC duties under supervision
→ **PIC U/S**, entered in P1 subject to the PIC's certification; C co-pilot →
**P2**; G pilot under instruction → **P/UT**, in the **Dual** column; L a
student as sole occupant → P1 (so solo also counts in P1). "Instructor" and
"Multi-crew" are not in Appendix B and are unconfirmed. Appendix B's **SNY**
(Case F(iii) — other flying duties, e.g. a relief pilot out of the seat; not
counted toward licence experience) has no field yet.

**EASA is TODO** (`available: false`): its names are in the table but it is not
offered in Settings and never named in a helper until AMC1 FCL.050 has been
read from the source. FAA is from 14 CFR 61.51 search excerpts.

Readers: the flight form's TIME rows and role picker, Settings › Auto-fill,
the dashboard breakdown, the import review card. A category is added in the
table and nowhere else.

**Crew complement** (`lib/utils/crew-complement.ts`) — `minimumPilots(type)`
reads the ICAO designator the flight already carries: 2 for the transport and
large business types (a LIST, because wake category and engine type both have
exceptions — the CJ4 is single-pilot, the Dash 8 needs two), `null` = unknown,
and then the record's own crew decides. Two things turn on it:

| | Rule (`flight-evidence.ts`) |
|---|---|
| **Multi-pilot time** (`multiPilotTime`, schema 4) | `isMultiPilotFlight`: a two-pilot TYPE (every airline sector, even imported without its co-pilot), a co-pilot role, both seats named, or a relief pilot aboard. A flight stored before the field takes it by the same rule on server and client (`inferMultiPilotTime`; `SYNC_PROTOCOL` 3 re-pulls once) |
| **Solo** (`soloTime`, schema 5) | auto-fill is OPT-IN (`isSoloFlight`: PIC, not multi-pilot, nobody else recorded — a record cannot see passengers). Solo on a two-pilot type, or with another pilot aboard, is FLAGGED in the form (`soloConflict`), never silently zeroed, and the form offers no USE button for it on such a type |

**Simulator time is an EVENT, not a field.** A simulator entry keeps its
session length in `simulatedInstrumentTime`, the field a FLIGHT uses for hood
time; the entry type tells the two apart, so an export can separate training-
device hours from simulated-instrument flight time without a second field. The
form shows a simulator's TIME as one "Session" row.

**Night is not split by role.** A night-PIC (or night-anything) figure, where
an export needs one, is the role time × night ÷ block for that flight. It is a
derivation, not a field a pilot has to log.

**The form shows the RECORD** (`asLogged`, `lib/utils/as-logged.ts`, 27 Dec
2026). It worked a flight's hours out afresh on opening and wrote nothing, so
it showed figures the logbook does not hold: a flight signed before IFR's rule
was turned on read IFR 4:27 on the form and 0:00 in the totals and the export.
While what the figures come from is as the row has it (times, airports, crew,
who flew, type, pins), the form's figures are the ROW's; change one and it is
all worked out by today's rules and written with the change. A flight worked
out with an airport not placed yet is finished once it is (`unfinishedRef`).

**One copy of the Auto-fill rules** (`autoCategoryTimes`). The form had its own,
without IFR or instrument time in it: with IFR on, a flight confirmed in the form
had IFR 0:00 until it was put in by hand (TR536, 27 Dec 2026), and a role or
night whose switch was off was shown as zero. `recalculateFlightFields` takes
the switches as a REQUIRED argument: three background passes had left them out,
and filled what the pilot had turned off.

**"USE x:xx" is not a lock** (`categoryState`, `lib/utils/flight-calculations.ts`).
An hour category is in one of three states, read off the record itself:

| | Stored as | Recalculation |
|---|---|---|
| `auto` | no override | its Auto-fill rule |
| `block` | override + a figure EQUAL to the block — what USE writes | follows the block when OUT/IN move |
| `pinned` | override + any other figure (typed into the row's duration picker) | left alone; a pinned ROLE time freezes the whole split |

**A pin is a figure of the pilot's, never an empty one put there early** (27 Dec
2026, the owner's TR536: + then − on Day Takeoffs the night before left it "set
by hand" at 0, and the morning's takeoff would never have counted). A count
tapped back to what the app works out is the app's again (`pinsAfterCount`), and
the flight's first OUT or IN lets go of every pin on an empty figure
(`pinsOnceBegun`, in `updateFlight` and in the form). A pilot flying with a
landing and no takeoff, or the other way round, is a flight check now.

**A time taken off again takes what it made** (`unflownPatch`, in
`updateFlight`). A recalculation only ever works figures OUT, so Undo after IN
on the Flight Deck left the block, night and role time in the logbook with no
IN, and after ON the flight time and the landing. `undo.test.ts` runs each Undo
through the stores and compares the whole record.

No extra field: equality is what makes a reopened flight still read as "USE".
Every writer carries `block` categories along — the form's apply effect,
`recalculateFlightFields`, and `updateFlight` itself (`blockFollowersPatch`),
because an eCrew import rewrites the block as a company-owned field and a
category left at the old figure would then read as a pin. Only a `pinned`
category makes an import treat the flight as hand-edited (`detectEditReasons`).
A lock icon on the row marks `pinned`; nothing marks `block`.

The breakdown shows every category that HOLDS time (a hand-logged IFR hour
used to vanish when its Auto-fill switch was off). The role picker no longer
offers "Examiner": it was never a role a flight can hold.

**More than two crew.** `additionalCrew` (any number) is shown in the SEAT
rows' own structure (`AdditionalCrewRow`): the ROLE is the label on the left
and opens the role menu, the NAME is the value on the right (person icon,
chevron) and opens the crew picker for THAT row, and a swipe clears it. Both
halves are editable on a filled row as on an empty one. "Add Crew" adds the
row first; the role travels with the pick (`additionalCrewField(role, at?)` —
`additionalCrew:<role>` appends, `additionalCrew:<role>:<index>` replaces that
row). The empty row is the form's own state — `crewSlot` remembers the crew
count it was opened at, so it is DERIVED away when the pick lands, and an
abandoned row writes nothing. Rows are addressed by INDEX, not crew-card id:
an imported member may carry no id, and such a row could be neither re-roled
nor removed. Never the same person twice (`withAdditionalCrew`), a role per member; "Relief Pilot" is the augmented-crew role and
makes a flight multi-pilot by itself. `assignCrewToFlight` is the one way a
picker puts a crew card on a flight — choosing an existing card, or creating
one in the picker (which used to save the card and assign nobody). An eCrew
schedule import seats the COMMANDER ("CPT - PIC - …", `commander`) as PIC and
this pilot in their own seat, and lists every other CPT/FO as a relief pilot
on a CREATED flight (`deriveSectorCrew`). Taking the first CPT and FO blindly
dropped a second-listed first officer from their own flight. A re-import gives an
EXISTING flight the report's relief pilots (`mergeReliefCrew` — by crew-card
id, else by name; never one already in a seat): one it lacks is added (the
owner's 18 Nov TR696), and one the report no longer lists comes OFF (29 Dec
2026: a training pilot dropped from TR134 stayed through every later report,
unsaid), where it lists a captain and a first officer. By itself ahead of the
flight, and after it where a report put them on (`AdditionalCrew.byReport`);
else, flown, it is asked. An observer or check airman is never touched. The diff is an `additionalCrew` change whose `to` is the list as the
review reads it ("Joe Chin Jia Hao (Relief Pilot)") and whose `value` is the
list the executor writes (`FieldDiff.value`).

### Which day a flight's times fall on (`lib/utils/flight-day.ts`)

A flight is keyed on the UTC date of its OUT — the ACTUAL once there is one
(the schedule parser's `anchor = actOut || schedOut`), the scheduled OUT
before. So a red-eye scheduled 23:55 and off blocks at 00:28 is dated the
NEXT day, and its schedule is the evening BEFORE its date (the owner's TR274,
Nov 2026). Two things got that wrong:

| | Was | Is |
|---|---|---|
| reading | the schedule read on the flight's date: the FDP's report came out 01:35 the next morning (Table A entered on 09:35 local), the Flight Deck's delay −23:27 | `scheduledOutMinutes` / `scheduledInMinutes` / `scheduledOutMs` / `scheduledInMs`: the schedule moved by whole days so the actual OUT lies between 6h BEFORE it and 18h after (`EARLY_OUT_MIN`; it was 2h and 22h until 23 Dec 2026, when an 11:09 OUT on a 16:05 schedule read as 19 hours late and moved the flight a day on — five hours early is a changed schedule or the wrong leg, on this day). The FDP calculator (report, the FDP's planned end, the circadian schedule), `estimateDutyIn` and the leg card's "(+0:33)" read through them |
| writing | an OUT typed by hand onto a row dated by its schedule left the date alone, so the red-eye read a day early everywhere — on the Flight Deck it joined the morning's duty, the "bar not updated" | `updateFlight` moves the date with the OUT (`dateForOut`, from the schedule when the row had no OUT, from the old OUT when it had one, back to the schedule's day when the OUT is cleared; against the schedule the SAME edit writes, where it writes one) unless the edit sets the date itself — what an import writes, for a hand entry |

**A leg late past the next one's schedule still comes first**
(`lib/utils/leg-order.ts`, 26 Dec 2026). A flown leg is placed by its OUT and an
unflown one by its schedule, so TR536 off blocks at 0530, six hours late, stood
AFTER TR537 (scheduled 0205): "Log TR537's IN", a turn at Changi, "TR125 landed
at WSSS" on the checks, and an FDP of "9:55 of 10:15" with a leg still to fly
that takes it to 13:00. Two hours' delay does it on a short sector.

| | |
|---|---|
| order | `inFlownOrder` (earliest first) / `inFlownOrderNewestFirst` (the logbook's list): a leg not flown yet, scheduled after one that has gone, comes after it. Run AFTER the sort by every reader of a duty's legs — `dutyFlights`, `dutySectorsOf`, the timeline, the list, `flightToComplete`, the flight checks, Share Roster, leave over a trip. Flown legs keep the order they were flown in |
| the plan | `pushedOn`: such a leg goes when the one before is in, moved by what it hands on (`delayHandedOn`) — `buildPlannedDuties` (the FDP, para 14) and Share Roster read it so |
| a rest down route | the way back retimed to that evening: `dateForRetime` takes when the leg ahead was in (`aheadInMs`), or 0205 to 2100 went to the evening BEFORE the way out; `retimeOffer` moves the rest by the dates as well as the clock (+18:55) |

Readers of a RECORDED time keep reading it on the flight's date; only a
schedule is read against it. `flight-day.test.ts`, `fdp-pipeline.test.ts` and
`estimated-in.test.ts` pin the red-eye.

### Every write is the pilot's, on the flight they mean (Dec 2026 audit)

The owner, after a photo's times went onto the return leg: "do thorough audit
to bugs like this". Everything that writes a flight was read for the wrong
record, the wrong day, and a figure changed with nobody asking. Checked first
against production (read-only): no flight there carried the damage.

| Was | Is |
|---|---|
| flicking through flights on a tablet wrote each one's figures as today's rules work them out — a SIGNED one's included | opening a flight writes nothing: what the form derives is in its baseline (`settledBaseline`) |
| an edit typed in the form's first half-second, or a NOW tapped and left at once, was lost | saved: the baseline is the row, not the form's first settled state; leaving flushes, and a flush before the lower sections are up recalculates from the store (`recalculateStoredFlight`) |
| a failed save left the form believing it had saved | the baseline is put back, so the next save sends it |
| a signed or locked flight took edits in its form | it is READ in the form (`SEALED_PROPS`: scrolls, takes no tap or focus) under a bar that says why (`SealBar`): Locked · **Unlock**; Signed by … · **Edit**, for this opening only. No camera on it |
| OUT NOW on a leg dated yesterday kept yesterday | NOW is now: today's UTC date goes with it, and a toast says so when the day moved — the form's and the deck's alike |
| a next leg or return of a flight landing past midnight UTC took the date it left | the ARRIVAL's date (`arrivalDateOf`) |
| an airport, aeroplane or crew member picked for a flight wrote the code alone — the IATA blanked, the offset and night the old airport's | `lib/utils/assign-to-flight.ts`: the pick and everything that follows from it |
| deleting, undoing or locking a flight in the list closed whichever flight was open | only its own form (`onDeleted(id)`) |
| New Flight from the app icon, or a shared photo, took a day tapped in the calendar earlier | today; only + takes the chosen day |
| a flight added and still blank became a leg of today's duty (at noon), and the deck opened on it | a flight with no times is no leg (`dutyFlights`) |
| taking the company's PF / PM on Discrepancies left a role that contradicts it | the role follows (`reconcilePilotRole`) and the hours are worked out again |
| the launch repairs and a reference enrichment touched signed and locked flights | they skip them; offsets are taken at each flight's own instant |
| a briefing note typed and left before the pause was lost; two halves of one procedure row overwrote each other | committed as the field goes; merged over the stored row (`saveProcedureNote`) |
| the Airports page said "No Airport Match. Add it?" while its table was still loading | "Searching…" until it has loaded |

### One name for an aeroplane and an airport

The Flight Deck said "Ho Chi Minh City" where the Airports page says "Tan Son
Nhat…" (the owner, Nov 2026). An airport is named by the AIRPORT DATABASE's
`name` wherever it is named — the Flight Deck's airport card, the briefing's
airport rows and headers (the WX list's or the weather source's name only
where the database has none). An aeroplane is named as the AIRCRAFT DATABASE
spells and types it — "9V-NCA A20N" as the Aircraft page lists it, whatever
"9VNCA A320" the logbook row or a live source carried
(`useAircraftRecords`, a primary-key lookup of the duty's few registrations,
`FlightBrief.fleet`, read in `legAircraft`).

### Entry Type (flight, simulator, positioning)

`FlightLog.entryType: "flight" | "simulator" | "positioning"` — a union rather
than another boolean per kind. Only a `flight` carries flight time
(`isOperatedFlight`).

**Positioning** (deadheading) is DUTY but no flight time. Its OUT/IN stay — the
FDP pipeline reads them, so the duty window covers it — but `positioningPatch`
zeroes every hour, count and PF, and every recalculation returns that patch
(pins included: there is no figure to own on a flight you did not operate).
`createDutyPeriodFromFlightGroup` leaves it out of the sector count, the sector
lengths and the flight minutes (Fifth Schedule para 8: not an operating
sector); the dashboard does not count it as a flight; the card shows its
OUT→IN as "pos" with a ticket icon; the form hides the role, landings and
approaches; and a report re-import never proposes PF, role, landings or hours
for it (`NOT_FOR_POSITIONING`), which would otherwise file tracked
discrepancies against a flight the pilot was carried on. Neither eCrew report
marks a positioning sector in the files seen so far, so it is set by hand. Rows written before it
exists carry only the legacy `isSimulator` flag, so **read through
`getEntryType()`** (`lib/utils/entry-type.ts`) and **write through
`entryTypePatch()`**, which sets both — the dashboard aggregate and the FDP
pipeline still branch on `isSimulator`.

A simulator carries its duration in `simulatedInstrumentTime`, NOT `blockTime`
(which stays `00:00`), so it never reaches flight-hour totals;
`entryDuration()` is what a card should display. The flight form's **Type** row
sits above the date and moves the duration across when the type changes.

### A Diversion (`lib/utils/diversion.ts`, Dec 2026)

A flight that landed somewhere else had one way in: change its arrival. That
lost where it had been going, and the leg flown on had to be made by hand
before the duty, the FDP and the rest counted it.

| | Rule |
|---|---|
| stored | `FlightLog.diversion` (schema 11): `{icao, iata, timezone, at, onwardId?}` — where it was GOING; `arrivalIcao` is where it LANDED, so every reader of an arrival is right as it stands. The FIRST plan is kept through a second choice, and choosing the planned airport again clears it |
| offered | on the Flight Deck's leg itself, under Out / Off / On / In, only while a leg of the duty in progress is in the air ("Not landing at WSSS? **Divert ›**" — `DivertLeg`; in the card's title bar it cut the title to "F…" at 360px); in the flight form, once a begun flight's arrival has been changed ("Was WSSS. Did it divert?" — `DivertNote`, off `replaced-arrival.ts`) |
| the panel | `DivertPanel` in the detail panel, `divert:<flight>` (`divert-key.ts`, `FlightDetail`): Landed At (the OFP's alternates, aerodromes near, on the way, back to the departure, or any airport), then Fly On to the planned airport — number, expected OUT / IN in UTC, a first guess of an hour on the ground and the distance —, then the DUTY WITH IT: sectors, FDP against its maximum, latest IN (`diversionDuty`, the real pipeline). Undo in the toast; Not Diverted in the panel |
| the leg on | an ordinary flight with SCHEDULED times, so the timeline, FDP, lookups and Next Leg know it. A diverted leg hands no delay on (its schedule was to somewhere else — `estimateDutyIn`); a leg never leaves before the one ahead of it has landed and turned round |
| FDP | every sector counts, the one flown on included, against the ordinary maximum — the owner's reading (24 Dec 2026: "if FDP allows it will still fall under the same. It has to abide by fifth schedule"). Nothing special is allowed for a diversion; the schedule's own wording on one was never found |
| imports | a report still carrying the planned destination changes nothing, one naming a third airport is still heard; the leg flown on is never offered for deletion by a report that lacks it |

### The Commander's Discretion (`lib/utils/roster/discretion.ts`, 24 Dec 2026)

The owner's TR124 / TR125 of 23 Dec ran 12:19 against 12:15 and read as a
breach for ever ("Yes we need it").

| | Rule |
|---|---|
| stored | `FlightLog.discretion` (schema 13): `{fdp?, rest?}`, each `{reason, note?, at}` — a fact about the DUTY, kept on one of its flights (the last operated for an FDP, the first for a rest, or wherever it already is: `discretionHolder`). `DutyPeriod.discretion` is read off its flights as it is built and carried through every merge |
| covers | `isCovered`: recorded, and past the limit by no more than 3:00 (FDP) or 2:00 (rest). Then the duty is EXTENDED (`DutyBlock.extended`, `ActiveDuty.extended`), the rest REDUCED (`RestBefore.reduced`, `NextDuty.restReduced`): amber wherever it was red, the figures never changed. Past the cap it is still a breach; a schedule has none |
| recorded | `DiscretionPanel` in the detail panel (`extend:<flight>` / `shorten:<flight>`, `divert-key.ts`): what it came to, how much of the allowance, on a duty still being flown the latest IN with it; the REASON is all that is asked. Undo in the toast; Share Report (`discretionReport`: text, no names); Remove |
| offered | the Flight Deck's duty card, once the duty is past its maximum or a live estimate puts it there; the FDP page's duty and rest details. It may be recorded on a SIGNED flight — it is no figure the signature certifies — by the pilot, never by an import |
| found | the FDP page lists an FDP past its maximum and a rest too short (four weeks back, and ahead) until it is recorded: a short rest was red on the chart and in no list. A tap opens that duty or rest |

### The flight form is in the order a flight is FINISHED (24 Dec 2026)

Off the owner's own edits (which fields each flight's `fieldVersions` say were
changed alone): PF / PM on one leg of nearly every duty — a report brings every
leg as PF —, an ILS with its runway typed on every leg flown, the captain's
signature. They were three screens apart. So: FLIGHT, DUTY, APPROACHES,
SIGNATURE, then CREW, TIME, LANDINGS (with Holds and IPC / ICC), REMARKS.

- **The runway is a tap** (`RunwayChoice`, `runwayEnds`): the arrival airport's
  own ends, off the geometry the device keeps. On a leg this pilot flew with no
  approach yet a tap writes the ILS and its runway; on one added with its
  runway blank, the runway. An airport it does not know: typed, as before. One
  shut as the flight landed (`useRunwaysShut`) is struck through, still a tap.
- **An approach is a row like any other**: its type, its runway, a swipe to
  clear it with the Undo. Its red bin and its "Precision" (the type says it)
  went in Jan 2027.
- **The signature is a row**, not a section to open first. It keeps the figures
  it was put to (`FlightSignature.certified`, `lib/utils/signed-figures.ts`, 27
  Dec 2026: of the owner's 33 signed sectors eight had their number, times or PF
  changed afterwards, with nothing said), and the row says what is no longer them,
  "Changed since: Flight Number TR553 → TR533" (`SignedSince`; amber unless it is
  the few minutes two records of a time differ by). One signed before says
  nothing. A relief pilot signs as one, and certifies nothing: it was "EXAMINER".
- **PF / PM is on the Flight Deck's leg** (`WhoFlies`, `useSetPilotFlying`),
  where it is agreed; the role and the counts follow as in the form.
- **The captain is asked while they are there** (`UnsignedAsk`): under the crew
  on the flight card, within a day of the duty, "4 sectors not signed yet ·
  Sign" — the Summary's own `SignSet`, `unsignedWith` for that captain.

### Signing by link (`lib/signing/`, 30 Dec 2026)

The owner: "I need to be able to send to people who have yet to sign my logbook …
they would likely not have an account … secure enough not for anyone to access,
yet easy enough … they need to add their licence number and sign as well." 104 of
the owner's PIC U/S sectors, under 50 captains, were unsigned.

| | Rule |
|---|---|
| sent from | Summary › Not Signed Yet, each captain (**Send to Sign**), and a flight's own form under its signature row (`SendFlightRow`; not a flight ahead, signed or locked). `SendToSign`: who, which flights, what it opens with, then the message itself before it goes (Copy / Share). Queued edits are pushed first (`makeSignLink`): the server is what the captain reads |
| the link | `/sign/<192 random bits>` (`signPath`, one page by a rewrite). It stood after a `#` until 31 Dec 2026: Telegram's preview card opens the address its own server was answered at, which never has the `#`, so the card said "Nothing to Open" and only the text above it worked (links sent that way still open: `tokenOf`). So it is in our request log; by itself it opens nothing, sends no referrer, and the worker never keeps it. Only its SHA-256 is kept (`signatureRequests`), so **Send Again** makes a new one, which takes the place of any it covers. 14 days, **Take Back** at any time |
| in person | the licence number is needed there too (the owner, 31 Dec 2026): Save asks for it and keeps what is drawn (`licenceProblem`, `signature-canvas.tsx`); it goes on their card, so once |
| opens with | the signer's STAFF NUMBER, off their crew card (every one of those 50 has it): nothing for the pilot to pass on. A card without one gets a six-digit code, sent apart from the link. Five wrong ones lock it; a try is counted BEFORE it is compared (30 at once: 5 compared), and the hash is salted with the link's own secret |
| reaches | the flights it was made for, of that pilot, and nothing else; read LIVE, so one put right is signed on the same link. In full (`entryOf`), never the remarks |
| the page | `app/sign`, `components/signing/sign-page.tsx`, a flight a card (`entry-card.tsx`): none of the app's machinery runs there (`isSignPath`: no sign-in guard or passkey sheet, no service worker, no database, zoom allowed). A card is in PAIRS, left and right: Out and In large, the two pilots with PF / PM beside their names, takeoff and landing, the role and the night. What is still needed stands over the button from the start ("Add your licence number, then sign"). Android draws its keyboard over the page: the page is made as tall as what is left and the field brought into it (`useOverKeyboard`). What is typed or marked is kept for the tab, a reload included |
| signed | name, licence number (required) and drawing, each checked on the SERVER (`readSignature`: bounded numbers, nothing else of what was sent). The figures shown are the ones signed: a digest a flight, and one changed meanwhile is shown again. Written as an ordinary field patch through `applyPush`, so every device pulls it, with `certified` and `link` (the form says "on a link sent to them"); a blank licence number on their card is filled, never one there |
| amended (`amend.ts`; the owner, 31 Dec 2026: "allow direct amendment and sign … it goes back to user to determine if to be accepted before going into the database") | **Amend** on a flight: Out, Off, On, In, who flew, takeoff and landing, P2 or PIC U/S, night, flight number, registration, each in its place; what follows is shown at once (block, role hours). It is signed WITH the changes, and the server keeps both on the request (`amended`), never on the flight. **Accept** (`AmendmentCard`, Discrepancies and the flight's own form) puts them on the flight with what follows and then the signature, on the device, with Undo (`accept.ts`); **Decline** leaves it unsigned, to be signed again on the same link. Not to be taken once the pilot has changed something else under it (`movedSince`). Every change checked by kind on the server (`readChanges`) |
| not signed | under Amend, **Don't Sign This**, with a line why: "Not my flight" |
| comes back | `SignatureWatch` asks every 3 minutes on screen while this device knows of a link that is out, else twice a day (sent from the phone, settled on the iPad). Simply signed: "6 signed by …", nothing to do. Amended or not signed: "1 amended, 5 signed by … · **Review**", to Discrepancies › **To Check** and its count, until it is settled |

Whether an authority takes a signature given this way could not be read
(caas.gov.sg refuses automated reads); it is the owner's to confirm.

### Notifications (`lib/alerts/`, 31 Dec 2026)

The owner, an hour before TR982 with its aeroplane still on its way in from
Haikou: "I will need a notification if aircraft doesn't land about 45mins before
our report time". A push, so it comes with the app closed.

| | Rule |
|---|---|
| 45 minutes | checked on 244 of the airline's turns at Changi that week (`lib/utils/dashboard/turn.ts`): landing to OUT takes 84 minutes at the quickest twentieth, 52 away. Taxi in 6 (the owner's 88 landings), passengers off about 15, the cabin about 25 (both estimates: no published figure found) make it ready about 45 after landing, so down 45 before the report is ready AT the report. Down 30 or less before it, 94% left ten minutes late or more; 30 to 45 before, 45% |
| line | `duty_aircraftAlertMin` (schema 16), Settings › Notifications: 30 to 90. Away from home the aeroplane is DUE about when its next crew report, so there it is told only once it is ten minutes late as well (`alertLineMs`) |
| told | `alertStep`: not landed at the line, once; again only where the landing slips by 15 minutes more; then that it has landed (one that was in time is never mentioned). No answer three rounds running is told too: silence means it has landed. `alertWords`: when it lands, when it is ready, and the OUT if that is late. Same tag, so each takes the last one's place |
| asked | the Flight Deck's own reading, `fetchDutyLookups` (`lib/lookup/duty-lookups.ts`), through the Edge door: the two cannot disagree |
| the list is LATE | TR119 was down at 0650Z by its own record and still in the air on its aeroplane's list at 0653. `seenDown` asks the record too, once it is within ten minutes: deck, brief and notification alike |
| clock | the host's plan runs a schedule once a day. The gateway Worker's cron, every five minutes, POSTs `/api/alerts/run` with the shared secret; everything else is the app's |
| said on the duty | off, nothing on the flight it was for said so (the owner's two devices, the evening it was made). The first leg's card says it from a day before the line (`AlertLeg`, `alert-leg.tsx`): "Not landed by 0615Z? **Alert Me**", one tap; on, "Alert if not landed by 0615Z". Gone once the line has passed, the aircraft is down or the flight has left; nothing where the device cannot have it or has been told no |
| device | on and off is each device's (`pushSubscriptions`, one row an address; `keepPush` registers it again once a day), off at sign-out, and dropped when its session is ended from another. Only the browsers' own push hosts are posted to (`PUSH_HOSTS`). The signing key is made on first use and kept in `appSecrets` |
| the worker | `push` and `notificationclick` in `sw.js`; a tap brings the app forward as it stands. An older worker cannot show one, so turning them on asks it first (`CAN_NOTIFY`: "Update the app first"). On an iPhone or iPad only the installed app has them |
| an iPhone or iPad (1 Jan 2027, "will it work on ipad with app in the background or closed") | sent DECLARATIVELY (`messageFor`, `web_push: 8030`, `mutable`): the worker is still asked first, and where it does not run (Safari clears the storage of an app long unopened, its worker with it) the system shows the same words. The event then carries `notification`, not `data`. Only to a device whose worker said it reads one (`CAN_NOTIFY` answers 2; kept as `declarative` on the row) |
| whether it is running (1 Jan 2027) | its silence is read as a landing, so a clock that stopped is SAID. Each round that read a pilot's flights stamps their devices (`lookedAt`); the card and Settings ask (`isWatching`, `usePushStopped`), and three rounds missed is "Alerts aren't running. Check the aircraft yourself". Never said where it could not be asked. An address the server has lost is given again at once, and after every sign-in: a device signed out from another one said "Alert if not landed by" for up to a day with nothing to come |
| out of reach | the push service holds it until the departure, and one a flight (`topic`): a phone back from no signal gets the newest. It was dropped after 30 minutes, already counted as told |

**A late inbound is read by the same turn** (`turnAt`): the deck gave an
aeroplane 30 minutes from landing to OUT, so TR119 down at 0651 for 0800 was "on
time". Now 85 at home and 55 away: "+0:16", amber, the reason beside the report
on the tile ("Report 07:00Z · TR119 · Landed 06:51Z") and "ready about 07:36Z" on
the card. A crew staying aboard needs 40 (`MIN_TURN_MIN`, 182 of the owner's).

### Ground duties, and a flight cancelled after the report (24 Dec 2026)

The owner's rulings: "if I have reported then it counts as duty"; a ground
course "counts as duty but not flight duty. You can do a check with my schedule
report". The October report agrees: its 64:48 duty hours are 52:48 of flight
duties and the 12:00 of its two training days, in full. They were drawn on the
timeline and counted ZERO, and no rest was measured from them.

| | Rule |
|---|---|
| a ground duty | `lib/utils/roster/ground-duty.ts`: a roster entry of type ground, training or positioning WITH a window is a `DutyPeriod` of kind `ground` — whole toward the 14 and 28 days, rest checked before and after it (para 3), no FDP maximum. No times (an "Available Day") = no hours. A training or positioning entry the logbook already has (a simulator, a positioning sector over the same time) is left out |
| run into another duty | less than ten hours apart they are ONE duty period (`joinGroundDuties`, in the pipeline after the merge): before a flight, the FDP opens at the ground duty's report and the table is entered there (the stricter reading, as paras 2(1)(b) and 9(2) have it for positioning and a simulator); after one, the duty runs on and the FDP still ends at the last on-blocks. The joined duty keeps the FLIGHT duty's id. Never past a day in all — that is a rest too short, and is said so |
| cancelled after the report | `cancelled-duty.ts` (pure), `cancel-flight.ts` (writes): the sector(s) go to the Bin and a ground duty `CNX`, "Cancelled TR438 WSSS–WADD, TR439", keeps the hours from the report to the release. With a sector already flown it runs from that sector's IN, and joins it. The later sectors of the duty go with it unless switched off |
| offered | in the flight form under In, once the report has passed and no time is on it (`CancelledNote` — under the four times, never above: it goes when an Out is stamped); on the Flight Deck's leg from its STD while still on blocks (`CancelledLeg`, the Divert line's place). `cancel:<flight>` opens `CancelledPanel`: Reported, Released (now, while it is fresh), and what counts — duty, no FDP, legal from — before it is saved. Undo in the toast |
| the Flight Deck | a ground duty is chosen and read as a simulator day is (`brief.duty.standby` with `sessions: []` and `about`) |

### Experience is the Summary's TOTAL column (`lib/utils/experience.ts`, 31 Dec 2026)

It was a page of its own for a week. The owner: "Summary and experience seem to
be an overlap" — hero, role, conditions, types, all twice, one over a period and
one in all (and not agreeing: the Summary called hood time on a flight a
simulator). ONE page now, ONE calculation (`experienceOf`, its `from` / `to` the
period), and every row says both: **the period · Total**. `/experience`
redirects; a tab chosen for it becomes the Summary's (`FOLDED`).

| | |
|---|---|
| figures | BLOCK, sectors, landings. A positioning sector is nothing, a simulator session its own line. Categories named by `TIME_CATEGORIES`, one holding nothing not shown, engines only where there is more than one class (`engineResolver`) |
| PIC U/S | certified only by a signature that is not the co-pilot's or a student's (`isCertified`); Not Signed Yet, right under the hero, opens the sectors by captain, with the next flight rostered together. Under CAAS "P1 + Signed PIC U/S" adds the certified hours to P1 (Appendix B, Case B) |
| Before This Logbook | hours flown before the first entry here, one entry a type (or all together): `experienceBefore`, one whole field of the synced settings, written over what is STORED (`saveBefore`). Typed as on paper (3200:30, 3200.5), read back as H:MM. In the Total and on their type, NEVER in a period: they have no dates. An entry dated over flights already logged says in amber how many would count twice — the pilot decides |
| Share Experience | the figures as text (`experienceText`), at the page's foot |

### The Dashboard — TWO pages, two routes

The dashboard is two PAGES (the owner, Nov 2026: "summary will be one by
itself") — they were two views behind a segmented control in one header,
because it was being asked two questions that want opposite layouts:

| | Route | Answers | Shape |
|---|---|---|---|
| **Flight Deck** (the home; was "Flight", "Legal") | `/` (keep-alive) | am I fine, where am I in my duty, what is this or the next duty like | a phone's screen of tiles and a second under it — the page SCROLLS with NO large title (Dec 2026), its timeline sticky at the top with the tiles going under it |
| **Summary** | `/summary` | what have I flown and how does it add up | period-scoped, scrolls |

Serving both from one layout is what turns a dashboard into a spreadsheet. A
pilot about to report wants an instrument they can read in two seconds; a pilot
reviewing a month wants depth and is happy to scroll for it. They get different
containers: the flight page's cells are counted off ONE SCREEN (and its
tiles may reach a second, scrolled under a sticky timeline), the summary page
is an ordinary `PageContainer`.

The Summary has its header (`SummaryActions`, `dashboard-actions.tsx`); the
Flight Deck has the header too — the drawer and nothing else (the owner, Dec
2026: "flight deck also have drawer button … lower like the rest"): Return
to Now is a chip in its timeline (`NowChip`), and while arranging Add Widget
and Done take the timeline's place (`ArrangeBar`). Each has its own sidebar row (DASHBOARD › Flight Deck,
Summary) and tab choice (`summary`; on a bar without it, the Flight Deck tab
lights for `/summary`). `useDashboardView` and its toggle are gone.

**No large title on the Flight Deck** (the owner, Dec 2026, on an iPad:
"remove the header for flight deck - it is causing too much scroll
problems"). It had one for a round (the row below, "the header"), sliding
into the bar like every page's: the page scrolled to dock it, a card docked
it first, and the sticky timeline waited for it. Now the bar carries the
drawer and nothing else, and the deck is the page from under it:
`PageContainer` with `fill` and no `title` (a column the panel tall at
least), the timeline sticky at `--chrome-top` + 1rem from the start, the gap
over it always covered (`[data-deck-head]::before`).

#### The Flight page — widgets in the order a pilot's day runs (Nov 2026)

The owner's rework of the legal page: "a smart dashboard that provides a great
overview in a chronological sense". `components/dashboard/flight-dashboard.tsx`
builds ONE model a minute (`FlightBrief`, `flight/model.ts`) and draws it as
tiles (`flight/widget.tsx`, faces in `flight/faces.tsx`, bodies in
`flight/details.tsx`):

**FLIGHT and DUTY are TWO tiles again** (round 50; the owner: "split flight
and duty widget/card. Bring back previous flight card. Where crew is displayed
on the right"). Round 49 had merged them, with the FDP figures beside the leg
where the crew panel was; the deck's TIMELINE now draws the duty, so the duty
tile is its line and figures alone (`DutyFace` → `DutyClockFace`, no strip),
and the flight tile is the legs with the CREW across its foot (`CrewStrip`,
Dec 2026 — the owner: the panel down the right "wasted too much space yet
names get [cut]": a line each from a phone's full width — `CrewList`, below;
initials from half a row; none narrower). Titles: "Flight & Crew", "Duty & FDP" (`WIDGET_TITLE`);
the duty card is `DutyBody` (its line, then `dutyRows`), the flight card the
legs and the crew (`FlightBody`). Each tile has its own edge: the duty's state
(`dutyTone`), the flight's late leg. On a standby the flight tile is not
drawn, the duty tile reads the standby and the airport tile reads home base.

**From a phone's full width the flight tile IS the logbook's card** (`LegCardBody`,
Dec 2026 — the owner: "6x2 on Google pixel 10 is almost the same as logbook
flight card. Let's use that as a template"): the leg's DAY large at the left
with the month under it and the leg dots under that; OUT — the block ("2:00
sch", "1:48 hrs") — IN, each time with how late beside it in amber from 10
minutes, "Live" before a source's actual, "not logged" amber an hour overdue;
the ROUTE large with each gate beside its airport and each CITY UNDER ITS CODE
("Singapore" under WSSS, "Penang" under WMKP — the owner, Dec 2026; it was one
"Jakarta → Singapore" line); the aeroplane and the flight
number; then by the tile's MEASURED height (`cardFitFor`, a ResizeObserver —
face units cannot tell 360 from 412): `short` stops there; `crew` (the 6 × 2)
adds the crew's names with the turn / report / inbound in a few words beside
them (`footInBrief`), and the cities from 106px (`CARD_CITIES_PX`); `foot`
(from ~150px) adds that line in full, the crew under it a LINE EACH, one
column (`CrewList`: the initials, the name, the seat, and at the right how
often flown together and when last — "11× · 7 Dec", "New"; the owner, Dec
2026: "each a line one column will do … show how many and last flown with
crew"), as many lines as the measured height holds, "+N more" for the rest —
with room for ONE line, that line is the first name with "+1" at its end (a lone
"+2 more" under an empty band named nobody, Dec 2026 audit).
A leg still to fly is in the ACCENT, as the
logbook and the timeline draw it. The CARD draws the same leg (`variant="card"`:
the cities under their codes, Open at the right of the number line, every value flying from the tile's —
`fl-day-`, `fl-mon-`, `fl-std-`, `fl-blk-`, `fl-sta-`, `fl-dep-`, `fl-arr-`,
`fl-depc-`, `fl-arrc-`, `fl-ac-`, `fl-num-`), then its table and crew — a line
each in one column (`CrewBody`: the whole name over the seat and "10×
together", when last at the right) — no eyebrow. A leg's crew counts its
history from before the DUTY, as the duty's does (`crewOnDuty`'s `duty`): the
tile read "11× · 8 Dec" (the duty's own first sector) where the card read "10×
· 7 Dec". Side by side on a wide
tile each leg is a phone's row (three thirds). Narrower than five columns the
tile keeps its route-and-number pages (`LegPage`, the ticket from 4 columns).

**The FDP bar is the timeline's bar** (`FdpBar`, Dec 2026 — the owner: "I like
the flight bar idea … use the bar that is in the timeline as reference"): a
faint line an hour behind; the duty, report to off duty (the last on-blocks
plus para 7(2)'s half hour), a faint box; the Reg 14 maximum a dashed box on a
duty still to fly; the FDP a firmer box to the last on-blocks; the legs inside
— flown in ink, to fly in the accent; past the maximum red; the pointer in the
accent reaching past the box. The same fills as the timeline (`DUTY_FILL`,
`FDP_FILL`, exported from `duty-clock.tsx`). The card (and a duty tile 1.5 rows
tall) puts the timeline's hour figures under it (`axis`).

**A card keeps its tile's edge** (Dec 2026): the sheet draws `TONE_BORDER` while
open as on the tile — a warning tile expanded lost its border.

**An edge follows the pointer AS IT SCROLLS** (`LiveTone`, Dec 2026 — the
owner: "card border only updates after timeline scroll stops"): the currency
and logbook edges are read at the pointer's DAY (`useBriefAtPointerDay`), the
limits' at its MINUTE (`useDeckPointerMinute`), each in a small wrapper that
re-renders alone as its key moves — the limits tile and the open card alike.
Every other edge is the chosen duty's, which already changes as the pointer
crosses one.

**A time in a card takes the timeline there** (`TimeTap`, `requestDeckAt`;
the owner, Dec 2026: "tapping on different time, report, in, max, scrolls
timeline to specific time"). The duty card's Report, FDP Plan / Max (to where
the FDP ENDS — the last on-blocks, the latest), IN Sch / Max, Estimated IN,
Last Duty, Legal From, a standby's From / Until; the flight card's OUT / IN
(STD / STA, the recorded time or a source's — `LegEndTime.ms`), its Report and
the Turn (from the leg before's IN). A faint dotted rule under the figure says
it can be pressed; its hit area reaches past the text. The timeline goes there
smoothly (`goTo`, landing exactly on the instant) and KEEPS the card's duty
chosen while it travels and rests there (`pinned`): a max IN lies in the rest
after the duty, where the pointer alone would choose the next duty and change
the card under the finger. The pilot's own hand on the strip (a press, a
wheel, a key), the < / > or Now releases the pin. So does coming to rest within ten
minutes of now: the strip follows the clock again, and a pin left on an old
duty went with it. A tap on the strip itself goes through the same `goTo`, so
it lands on the instant tapped exactly, not the whole pixel a smooth scroll
stops on. The travel is the strip's OWN animation (`placeAt(t, true)`:
scrollLeft written per frame, 220–520ms eased out), never the browser's
smooth scroll: a touch during a native scroll animation only STOPS it and the
phone swallows the tap, so tapping the strip again before it settled did
nothing for a tap or two (the owner, Dec 2026). The pilot's own press, wheel
or key stops the travel (`stopTravel`); a tap mid-travel sets off from where
it is. Reduced motion jumps.

**ONE template at every width** (Dec 2026 — the owner: "4x2 and smaller vs
5x2 and bigger, if possible keep theme and layout similar, 4x2 we can exclude
date on the left or make it smaller, but not make it totally different"): the
flight tile is the logbook's card (`LegCardBody`) from HALF a phone's row
(`flightFaceSize`, cols ≥ 1.5) — its day large from five of six columns
(`date: "full"`), smaller at four (`"small"`, a 44px column, the dots under
it), gone at three (`"none"`, the dots at the tile's top right). Narrowed, the
block drops its "sch" / "hrs", the codes are 1.3rem, the crew line is their
initials, and the crew LIST drops the seat (and below four columns the "· 7
Dec", keeping "10×"). Measured at 3 × 2, 4 × 2, 5 × 2, 6 × 2, 3 × 3, 4 × 3,
6 × 3 and 6 × 4 on a 411px phone.

| Tile | Glance | Its card adds | Title bar |
|---|---|---|---|
| Duty & FDP (`flight/duty-clock.tsx`; the owner, Dec 2026: "duty start, plan and max FDP, plan and max IN", then "still looks too cluttered. For quick glance attention" and "all widget should take alignment from timeline") | READ AT THE TIMELINE'S POINTER, to the minute, AS IT SCROLLS (`useDeckPointerMinute` — not once the scroll stops): the STATE there — Off Duty before the chosen duty, On Duty inside its FDP, Duty Complete past its last on-blocks — with the duty's day muted at the right where it is not today's and its CIRCADIAN load ("EARLY", "LATE", "WOCL", `circadianWords`); ONE line, large, in its tone: before it "Next duty in 5:20" (the pointer to the report, `formatRestSpan` — the owner: "while it is off duty, a reminder that next duty is in xx:xx"; a short rest, or a live delay into the maximum, instead), inside it the FDP left AT THE POINTER ("2:35 FDP left"; on duty now a live delay — `estimateConcern` — or an exceeded FDP first), past it how far inside its maximum it ran ("7:15 under max FDP", "0:10 over" red); then TWO FIGURES at the tile's foot, side by side (`DutyFigures`): FDP (planned, or flown) and IN (the schedule, the logged IN, or a source's), each with "max …" small under it. The start is the card's. All off ONE set of numbers, `dutyCore`, which the card reads too. Narrower than half a phone's row the two stack as a table — label left, value and its "max …" under it right-aligned — from two cells tall (the owner, Dec 2026: "in 2x2 I still want max FDP and max in"); under 92px of height the state's words give way (`.duty-face`, a size container), the headline below saying it in the state's colour, the day leaves the state row, and the line says "Next in"; one short row keeps the FDP. A standby: "SBY in 5:20" / "Not called", Left (or Length) · Until; nothing ahead: Rest · Legal | a TWO-COLUMN TABLE, label left and value right, in the order the day RUNS (`dutyRows`; Last Duty is the card's ALONE — `cardOnly`): Last Duty, Rest (FORECAST to the report), Report (it was "Duty Start" — the owner could not find the report time; the tile's figure is "Report" too), FDP (Plan / Flown · Max, `DutyRow.pairs`), on duty no FDP Left row — the state line over the table says it (an exceeded FDP keeps an "FDP Over" row, red) — IN ("Sch" while only the schedule is known, "In" once logged, "Live" once a source has it down · Max), then ESTIMATED IN while the IN is the schedule, a source has been asked and the estimate differs from it or comes within the hour of the latest IN — "As scheduled" or "On time" alone repeated the IN row (`estimateRow`: "0:40 late · 1:10 to latest", amber within the hour of the latest IN, red past it). No Further Delay or Waiver Max IN rows (the commander's discretion is the FDP page's), no Spare row. The face's figures FLY into these rows (`duty-start`, `duty-fdp`, `duty-fdp-max`, `duty-in`, `duty-in-max`); under the title bar the card keeps the face's state and line (`DutyClockFace inCard`), then the FDP BAR (`FdpBar`: the whole allowance as the track, the planned FDP a firmer tint, each leg darker, a tick at the pointer, past the maximum red) over the table — the same bar a duty tile three cells tall or more draws between its line and its figures, where the middle was empty (Dec 2026 audit). The tile's strip is gone — the deck's timeline draws the duty | FDP › |
| Flights & Crew (the chosen duty, a LEG A PAGE — the owner, Nov 2026: "tracks individual flights, swipeable to first or second leg") | Now / Next / Later · day, "Leg 1/2"; the duty's day bar with the leg on show lit (the others dimmed); the LEG — its route large, flight number and times, its gate, its last line (`legLine`, below); dots under it (`Pager`, controlled, its page remembered by `useRememberedPage` so the card opens on the leg swiped to); that LEG's crew in the panel (`FlightBrief.legCrew`), the panel and its divider running the tile's FULL height. It opens on the leg the duty is on (`legNow`). Before this: a 24-hour DAY BAR (`DayBar` — a line each hour behind the bars, all one height and every sixth bold (`HourLines`, the owner's reference), its hour centred under it, in the pilot's clock, shifted in 6h steps so the duty fits; the duty track and each leg SQUARED off and 18px tall so their ends read, flown legs in ink, a now marker); the route large ("WSSS–WIII–WSSS", 17px under a 15rem column, 21px above); first out – last in with the FDP/max; flight numbers · "One more leg" · the next gate · the aeroplane line — or, for a later duty, the rest before it. Now (the owner, Nov 2026: "show aircraft in use, gate, essentially flight info") each leg page carries its GATES BESIDE ITS AIRPORTS — the departure gate left of the departure, the arrival gate right of the arrival, each a small chip, a narrow dashed slot while one is awaited (`GateChip`; the owner, Nov 2026) — and its AEROPLANE — registration and type, else the TYPE the logbook flies it on (`loggedTypeFor`: the leg's own, the last type logged on the same number, the last type logged at all — the owner, 22 Dec 2026: "instead of aircraft TBA — get info from logbook … A20N, A21N"), "Aircraft TBA" only with none — on a line of its own, then ONE line for the turn (`legLine`; the owner, Nov 2026: no "then VVTS–WSSS", no rest — the duty card has it): on the leg the pilot TAKES OVER, when the inbound landed and at which gate ("TR289 · Arr D41 · Landed 19:31Z · 29m ago" — it decides idle power and the APU after start; the gate is where our aeroplane is, one-glance information, left out only where it is the departure gate the tile already says — `inboundGate`); on the leg they LEAVE it after (`handsOver`: the duty's last, or the one before a change of aeroplane), the flight that takes it over and when its crew report at the aircraft, its STD − 1h, or the time it now leaves where a source has it ten minutes late or more ("Next TR290 · crew 05:30Z" — whether to secure the aeroplane, and an INIT request for them) — read off `aircraft/whereabouts` after our own flight (`DutyLookups.onward`, by leg; `onwardLines`), else the onward the flight's own record works out; the CREW as a STRIP across the tile's foot (`CrewStrip`, Dec 2026 — it was a panel down the right, 40% of the width and mostly empty, cutting the names): a chip each from a phone's full width — the whole name with the seat RIGHT AFTER IT (no initials badge — the owner, 22 Dec 2026: "initials doesn't correlate to anyone … crew role to be inline with name, after name"), the seat AS THE PILOT'S LOGBOOK RULES NAME IT (`crewRole` → `roleLabel`, "PIC" / "P2" under CAAS, "Relief") and, on a tile 1.4 face rows tall or more, times flown together or "New" — as many as ~150px each allows, "+N" for the rest; the first word of each name alone from half a row (`briefName`); none narrower. The leg above it has the full width. A tile THREE SQUARE CELLS TALL or more (a face row, `FlightFaceFit.ticket`) draws the leg as a TICKET (`LegTicket`; the owner, Dec 2026: "now that flight and crew card is a little bigger … declutter + display important info"): each end under its own airport — the code large, its gate chip beside it, the city under it, then its time — joined by a line with the aeroplane on it and the BLOCK under the aeroplane; each time says what it IS in a small label (`legEndTime`: "STD" / "STA" the schedule, "OUT" / "IN" recorded, "Trk" a tracked time held back for the pilot to confirm, "Live" a source's actual) with how late beside it; the block between the two ends gives way before they could meet (`crowd`, a container query on the row — "LIVE 0455Z +0:20 — 1:42 sch LIVE 0626Z" overlapped on a 412px phone, the owner, 22 Dec 2026) ("+0:33", amber from 10 minutes; a live delay on the schedule; "Not logged" an hour after it was due). Under it the flight number and the aeroplane on one line, and at the page's foot, over the dots, the turn line — the inbound's landing or the flight after ours, else the TURN before this leg ("Turn 1:06 at WIII", amber when short, `turnText`), else — on the FIRST leg — the duty's REPORT ("Report 12:59Z", `reportOf`); before the report, the report leads on the first leg even over the inbound (`legFootLine`, which names its morph key by what it says: `fl-next-`, `fl-turn-`, `fl-report`). The owner, Dec 2026: "return legs shows turn around time. Outbound leg or first leg should show report time. Currently no where to check reporting time" | under the title bar the duty's eyebrow and day bar, then a LEG A PAGE swiped as the tile is (`FlightCardLegs`, `CardLeg`; the owner, Nov 2026: "place pagination dots below 'open trxxx'", "a revamp on the contents between the timeline and crew. No repetition. Content from widget move to position"): the leg as the tile's TICKET (`LegTicket` — its codes and times flying from the tile's, `fl-dep-` / `fl-arr-` / `fl-std-` / `fl-sta-`) and the flight number, then the leg's two-column TABLE (`CardTable`, the duty card's shape) in the order it runs — Inbound (the tile's last line flies here; its origin and STD under it), Next Flight (the tile's onward line flies here — at the TOP beside the inbound, the owner: "so users know where to look for connecting flight"), Aircraft (the tile's aeroplane flies here), Turn, and a gate row only for what the ticket's chip cannot say: why a gate is EXPECTED. The gates and the OUT / IN are the ticket's, said once (Dec 2026 — the card had an OUT row, an IN row and a gate row each under a ticket that already said them). The ticket's times follow the owner's rules for the OUT / IN rows they replaced: the schedule until recorded (or a live source's actual, "Live" — the owner: "either actual in or derived in"), then the recorded time with how early or late beside it (`offSchedule`, amber from 10 minutes); no Est. OUT / Est. IN, no terminals. On a tile too short for a ticket the number line is the SCHEDULE always (`scheduleRange`), with "OUT +0:33" beside it once off blocks (`LegChip` — before, a live delay "OUT +0:40"), never "On blocks". The flight number's line carries the AEROPLANE as the tile's does ("TR603 · 9V-NCA A320", `fl-ac-` flies to it — its Aircraft row stays only to say why it is EXPECTED) and a small "Open ›" capsule at its right (`OpenFlight` — it was a full-width button, a row to itself); the DOTS at the card's FOOT, held over the footer line, not scrolled (`FlightCardDots`, `SheetContent.foot` — the owner, Dec 2026: "pagination dot should be at bottom of widget and card"), as the tile's are at the tile's foot (its pager is always `fill`). On the FIRST leg a REPORT row leads its table — the time and how long before the STD ("1:00 before STD") — and the tile's report line flies to it; no Off Duty (the Duty card's). Then the crew a LINE each (`CrewBody`): the whole name with the seat right after it, and at the right times together · when last ("2× · 1 Jun", "New"); no initials (the owner, 22 Dec 2026); a tap opens their card — ALL of it: the flight crew, then the CABIN under a caption of its own (`CrewMate.cabin`; the owner, Nov 2026: "include all crew member. But for logbook we only focus on flight crew") from the flight's `cabinCrew`, flown-together counted by crew id (`cabinKey`); the tile's panel keeps the flight crew | the gates' re-check (an icon, only once gates are asked), Briefing › — no FDP (the owner, Dec 2026: "flight card no longer deals with FDP") |
| Airport (`flight/airport-tile.tsx`; the owner, Nov 2026: "combine airport and weather widget … they will synergise well together" — it was a Weather tile and a Destination tile) | one airport of the duty a PAGE — every one it touches, departure and return to base included (`airportsOf`, the weather briefs) — opening on where it goes next, swiped between with dots at the FOOT (`Pager` with `fill`) — the dot of an airport that is the tile's cause for concern AMBER, on the tile and the card alike (`stationConcern`: its hazards, or a tailwind on a destination's favoured runway — the card opened on WSSS with an amber edge and nothing amber in sight, Dec 2026 audit), drawn as a STATION after the owner's widget, the RUNWAY DIAGRAM in the CENTRE and the text in the four corners. The diagram (`RunwayDiagram`, `flight/runway-diagram.tsx`, shared with the card) is CENTRED in the tile (the owner, Dec 2026: "I would prefer airport circle to be in the center") and as LARGE as it can be there clear of the text — `centredCircle` (`lib/utils/dashboard/largest-circle.ts`, tested) over each LINE of the corners (a ragged corner — the code wide over the narrow runways in use — is not one box), re-read by a ResizeObserver whenever the tile or a corner changes size, in layout values (`offset*`, which the card's scaling morph does not move); left out under 40px (the owner, Nov 2026: "allow ring to occupy as much space as possible without any text covering it or it covering any text"). The boxes measured are each corner's RESERVED room as well as its text (`ReservedCorners`: invisible, the widest each corner can be at that size — the code in W's, two runways in use, "888° 88kt G88", "Ceiling 100ft", "-88°/-88°"), so the ring has ONE place and size on every airport page (the owner: "doesn't has a fix place it changes airport to airport"); a real corner wider than its reservation still keeps the ring off it. In it: the airport's runways to scale off their thresholds inside a ring of dots, the one LANDING on in the accent with a dashed approach coming in over its threshold to an arrowhead, the one DEPARTING from in ink with an arrowhead leaving past its far end, the rest muted (with nothing from the traffic, the wind's runway carries the approach, muted), and the wind a wedge on the rim where it comes FROM (amber at 25kt or a gust). On a tile wide enough for the dots' row to carry it (a phone's half row or more, one airport at a time) the corners hold ONE short thing each, hugging their corners, each beside what it goes with (the owner, Dec 2026: "wind to go along with runway in use … temperature to go along with qnh, and cloud by itself") — top left the code (15px), top right the low cloud alone, bottom left the runways in use (stacked, 11px) over the WIND, bottom right the temperature over the QNH — the wind and the QNH in the dots' row, either side of the dots ("250/15G25", `WindCompact`, `Pager`'s `footLeft` and `foot`), swiping with their page: the ring went from 110 to 124px across a phone's 3 × 3 (the owner, Dec 2026: "as big as possible when still in the center … you may rearrange the contents"). The wind's wedge on the rim is SMALL (±10°, 7% of the ring deep) and the runways take the room inside it (the owner: "reduce the size of the wind indicator so the runway can be a little bigger"). The code is reserved as "WMKK" (`reservedCode`), not every letter a W, which reserved more than any code takes. Otherwise (a narrow tile, or airports side by side): top left the code (18px) and, where the tile's MEASURED height has room (`RUNWAYS_FROM_PX` — rows alone missed a 3 × 2 tile on a phone whose status bar takes its share), the runways IN USE under it, one a line ("✈↓ 25L" over "✈↑ 25R"); top right the wind in words ("220° 15kt G25"); bottom left CAVOK where the METAR says so (`Conditions.cavok`), else the LOW cloud — the lowest ceiling at or below 3,500ft, else the lowest layer there, as the METAR writes it (`cloudLayer`: "BKN011", "SCT008CB"; `skyOf`, `LOW_CLOUD_FT`) — else poor visibility or rain, else NSC / NCD / SKC / CLR as the METAR codes it (`Conditions.noCloud`; the owner, Nov 2026: a blank corner gave no one-glance assurance the sky was read), else NOTHING (the owner: "at 30000, it is not of concern", then "up to 3,500ft"); bottom right temperature / dew point; the QNH ("Q1011") in the ROW OF THE PAGER'S DOTS, at its right (`Pager`'s `foot` — the owner, Dec 2026: "QNH to sit inline with the dot pagination", so the ring has the bottom right as well; side by side on a wide tile each station keeps it under its temperature). With pages to swipe the QNH is part of EACH PAGE and SWIPES with it, while the dots stay put over the row (`footInPages`; the owner: "qnh also swipe together with widget page. But pagination dot stays"). The runways in use are 12px lines under the code, two pixels apart, reserved as tightly as that, and the ring is kept clear of each LINE of a corner, not the corner's box. No local time or zone (the owner: the card has them), no alert icon. No distance, no TAF on the tile | the SAME airport, swiped the same way (the page is shared — `useRememberedPage`, `ap:<duty>:<airports>`; each page as tall as itself, the pager's window following it): above, the airport as a PICTURE (`AirportPanel`, after a station-weather widget the owner sent) — the CODE large, the card's first line with no padding above it (Dec 2026: "white space above icao") (the tile's, flying in) and the airport's NAME under it in smaller type, as the airport database gives it, WRAPPING to two lines rather than cut short (the owner, Nov 2026: "swap font size and swap position … else the full airport name will always be truncated"; one name everywhere, below), and on the code's line at its RIGHT the LOCAL time in the pilot's clock format (12 / 24-hour, colon or not — `formatInstant` with Zulu off, at the page's minute clock) with "LT" small beside it, and under it the offset ("UTC+8") with day or night on arrival — the offset said APART, as what local time is, so "22:30 UTC+8" cannot be read as Zulu plus eight (the owner, Dec 2026) (no distance — the owner: it means nothing there); the wind and gust (amber) • temperature / dew point • QNH on ONE line, and ONLY those (visibility, ceiling and the frequencies went — the owner); the runways IN USE, a row each ("✈↓ 25L 13kt↓ 7kt→ 2 arr · 20m", "✈↑ 25R …"), else the one the wind favours ("by wind"), beside the same `RunwayDiagram` (`runwayShown`); its runways with length; the TAF aerodromes NEAR it with their weather; last there and arrivals this year. Below, its reports (`StationWeather`): its hazards as chips — NO flight category anywhere, VFR / MVFR / IFR / LIFR (the owner, Nov 2026: "I don't need any VFR, IFR, MVFR taggings"; an alternate's chip is its hazard alone) — the METAR's raw text, and the LATEST TAF WHOLE (captioned "TAF · 18Z–24Z"), its lines NOT indented (a lit period's wash reaches past the text) with the periods over the duty's times there lit — the wash reaching past the text but never past its PAGE (each `Pager` page carries the 12px edge itself, so the wash stays inside its page and never draws into the next), each TAGGED at its right with the legs it covers as a glyph and the flight's digits ("✈↑ 275", "✈↓ 274" — the owner, Nov 2026: "TR275 DEP 02:35Z" under every lit period cluttered the card), the rest muted. Then EN ROUTE, legs that list the same aerodromes on ONE line ("TR602 · TR603", `EnRoute`) — each leg picks its own (`pickAlternates`), so a turnaround's two ways list the same set (the owner, Dec 2026: the way back listed different ones, because the way out had "taken" the best). The airport's HEADER (code, name, the time there) is STICKY in the card, and the info under it (the picture, runways, alternates, last visit) scrolls up UNDER it as the reports are scrolled; once the weather picture has gone under, a one-line summary hangs from the header ("020° 8kt · Q1010 · ↓25L", `useInfoUnder` — one rAF-throttled scroll listener, state only when the answer changes) — the accordion is the SCROLL, not a tap (the owner, Dec 2026: "activated by scrolling of metar or taf, provided there is an overflow"); nothing to scroll, nothing folds. The reports are the panel's `children`, inside the same box, because a sticky element sticks only within its parent; the header is `-top-3` because the scroller's own padding counts against `top`. Pager windows are `overflow: clip`, not hidden (hidden is a scroll container, and the header then sticks to nothing). A swipe to another airport scrolls the card back to its top. It replaced a measured auto-fold (`useFoldToFit`) that folded the info after every swipe (the owner's report). The DOTS at the card's FOOT (`AirportCardDots`, `SheetContent.foot`), as the flight card's — they sat mid-card, between the TAF and En Route (Dec 2026 audit). The code, time, category, QNH, temperature, the runways in use, the dots, the wind's words and the runway diagram FLY from the tile into their places (`ap-*` morph keys, on the page on show only) | "Checked 06:07Z" (`weatherStatus` — Updating…, Couldn't update) beside a re-check ICON, never a "Refresh" button (the owner, Dec 2026: not apt — the reports follow by themselves every ten minutes) |
| Currency | a DOT CALENDAR (`CurrencyDots`, `lib/utils/dashboard/currency-dots.ts`, tested; after a "days of the year" widget the owner sent): a dot a day, seven to a column (Monday at the top), running AHEAD from today — or from the TIMELINE POINTER's day once it is scrolled to another (`FlightBrief.currencyAsOfMs`, read in the TILE as it scrolls — `useBriefAtPointerDay`, `flight/at-day.ts`: read on the page, every tile re-rendered at each midnight a fling crossed — and in its CARD as it scrolls too (`PointerDayBody` — read where the pointer came to rest, the card's dots changed only once the strip stopped: the owner, Dec 2026), as the limits are read at it; the owner, Dec 2026: scrolled to 19 Dec it showed today's dots — "it should be updating day to day"), a later duty's report while a jump has not landed yet. TODAY is worked out from the clock (`currencySummary`'s `todayMs`), never the `daysRemaining` stored when the currencies were read — the page is kept alive for days: each document's days left and state as they will stand then (`currencySummary`'s `asOfMs`, `daysLeftAt` on the Singapore day; one gone by then is EXPIRED, red — the owner, Dec 2026: "warning be in amber but expired should be in red"; a recency lapsed by then red too), recency's days to its lapse from that day, the label "· at 22 Nov" and the card "As at …" (ALWAYS said — "As at today, 8 Dec 26" at now — so scrolling to another day changes words, not the card's height; its dots centred on the columns the start fills) — SIX MONTHS at most, the card included (the owner, Dec 2026: "up to 6 months instead of 1 year"; `lookAheadFor`), 90 days where six do not fit; the tile MEASURES its room (a ResizeObserver) and lays itself out from it (`currencyFacePlan`, tested — the owner: "rework on widget from 2x2 to bigger"): the dots at a pitch that fits (6.5–13px a day), the closest names UNDER them or BESIDE them (a list at least 140px wide), six months preferred, then more names (up to three count toward the choice), and then AS MANY NAMES AS THE ROOM HOLDS (`rows` up to every currency — the dots stop growing at 13px, and an iPad's tall tile left an empty band over them with two of five named, Dec 2026 audit); a name too long for the room beside its figure is its CODE ("DG", `CurrencyLine`'s `room`), as in the figures variant; with no room for dots and even one name, the closest as figures over their names (a phone's 2 × 2 and 3 × 2); calendar dates so a 29 February is a dot, and ALWAYS the same number of columns for a look-ahead (`weeksFor` — the most it can need, started on a Sunday; the owner, Dec 2026: following the pointer, a start on a Sunday took a column more than on a Monday and the dots changed size) — each currency's last valid day lit in its state's colour (ink, amber, red; dark cockpit), the CLOSEST ringed — the SVG's viewBox carries a margin, so the ring is not cut on the bottom row (the owner's report) — today an ink ring, month names under it; then the closest by name and figure (`currenciesBySoonest` — gone first, then by expiry; recency judged against the DUTY, "before duty" when it lapses first), more of them in a tall tile; "+2" beside the label, in the worst one's colour, counts flags past the rows named | six months ahead as dots across the card, every expiry INK — a tap on a dot or a row SELECTS that currency (a second tap deselects): its dot alone in colour (its state's, else the accent), the others dimmed, and the days from today up to it FILL IN in the calendar's own order — down each week, then the next week — each dot growing in and staying lit, 4–24ms a day, about a second for six months (`.currency-fill`; the owner, Dec 2026: the old flash-and-fade read as a wave sweeping across, "instead of how days and weeks suppose to progress") — how many days, at a glance (the owner, Nov 2026: no colour code; "the highlighted dot will be the only one colour coded"); then ONE line each: name, expiry (or "before duty"), days left, flag — recency with T/O, LDG and its lapse. A row no longer navigates: the Currencies page is the title bar's | Currencies › |
| Limits | ALL FOUR LIMITS AS ONE CHART (the owner, Dec 2026: "instead of jumping from one chart to another, we track them in one new chart … 1 chart tells the full story, with indication of which one is the limiting one"; `HeadroomSpark`, `flight/headroom-spark.tsx`): at each instant the HOURS LEFT in the window with the fewest left (`headroomAt`, `headroomSeries` on a clock-fixed 3-hour grid, 21 days back and 14 ahead, `lib/utils/dashboard/deck-timeline.ts`, tested) — IN HOURS, never a share (the owner, Dec 2026: "12mth is 1000hrs while 14days is 90hrs. By % would give a wrong indication of how much closer we are"), the dashed limit line near the top being none left and the foot the smallest limit (`headroomCeiling`, 90h — the most the line can read) — so it climbs as the closest limit runs out and never jumps when another window takes over; solid to now, dashed faint where the roster takes it, a dot at the pointer; ink / amber once the binding limit is 80% used / red at it, and any stretch PAST the limit red whatever the colour at the pointer (a clip above the limit line — the roster's breach ahead drew in the amber of now, Dec 2026 audit). Under it a BAND names the binding limit stretch by stretch ("Duty 14d", `bindingRuns`), the one at the pointer lit. Top left the binding limit at the pointer (`tightestLimit` — the FEWEST HOURS LEFT, so it agrees with the chart) over the instant read; top right what it has LEFT; bottom left its NEXT CHANGE (`nextLimitChange`, "−5:10 +4:50"); bottom right its hours used over "/90". Narrower than half a phone's row what is LEFT takes the line under the name (beside it, the name was cut to "Dut…"). A tall wide tile lists the OTHER limits under the face, fewest hours first (`LimitsEach`, "Other Limits": what each has left, used/limit beside it — the binding one is the face's headline, and the list said it twice, Dec 2026 audit) | `LimitsBody`, ONE story read top to bottom (the owner, Dec 2026: "too cluttered to digest" — a hero, a readout, a four-up grid, tabs and a second chart said the same figures several times): the HEAD — the binding limit and the instant on the left, what it has LEFT (large, in its colour) over its used/limit on the right — at the pointer or under a finger on the chart (a SCRUB; a tap on the head returns it); the combined chart (96px) with its band and dates; the FOUR limits one line each at the same instant (name, used/limit, left; the binding one bold), in the regulation's order so a scrub does not reorder them (`HeadroomSpark`'s `below`); then Next Change (of the binding limit — "Today" only when it IS today: scrolled to 9 Dec it read "Today", `changeDay`) and Tightest Ahead (the fewest hours ANY limit has left on a rostered day within 60 days) in the card's table. No tabs, no per-limit chart (`LimitSpark` is gone), no This Duty row | FDP › |

**The flights tile, the owner's round (Nov 2026).** A schedule delay is said
against what it delays — "OUT +0:33", never a bare "+0:33" beside the times
(it read as the flight running long); every delay is "+H:MM". A leg whose
aeroplane is not yet assigned but follows a turnaround carries the previous
leg's tail as EXPECTED (`legAircraft`: "9V-NCK · expected"; the card says
"Expected · after TR274, not yet confirmed") rather than "TBA". Before that,
the CONNECTING flights name it (the owner, Nov 2026: "we already know the
connecting flight TR537, we can do a lookup on TR537 aircraft in use … even a
further traceback"): a leg no source has a registration for asks
`flight/suggest` for that day's scheduled registration of the flight its
record names as its inbound, then that inbound's OUTBOUND (an odd TR537 is flown by
the aeroplane of TR536 — `outboundOf`, tested), then the onward flight
(`DutyLookups.viaConnection`; "Expected · as TR536, the connecting flight").
The order is the logbook, the leg's own lookup, the leg's briefing, the
connection, the turnaround. The aeroplane asked after for the inbound line is
the next leg still to go that the pilot TAKES OVER (`inboundLeg(legs, regOf, gone)`:
the first, or one on another aeroplane than the leg before). On a turn it is the
one they are sitting in: the return said "TR536 · Landed 0055Z" to the crew that
had landed it (the owner, 27 Dec 2026: "I'd want to know the next flight taking
over my aircraft … unless there is a change in aircraft for a 4 sector flight"). No terminal is
shown at all any more (the owner, Nov 2026: "gate number is good enough").
An amber edge points to its reason: the late leg's
DOT is amber too (`Pager`'s `dotTone`). The crew panel is drawn only when
there is flight crew to list — "No crew yet" was dead space. "N ago" is read
off the page's one minute clock in tile and card alike; two screenshots taken
five minutes apart differ by five minutes.

**What a pilot asks, before, during and after** (round 51 — the owner: "do
thorough research on what are the information that pilots want or are
concerned about before, during and after a flight"). Read across briefing /
EFB vendors (Jeppesen, Bytron, Aviobook), the crew-app market (RosterBuster,
CrewZApp, Aircrew FlightMate, APDL, BeCrew), the FAA and NASA fatigue
material, and line pilots' own accounts. Each question has its place:

| | The question | Where |
|---|---|---|
| before | when do I report, and how long have I got (to sleep, to leave) | Duty: report clock, "2:55 to go" within the day (`reportCaption`) |
| before | am I legal for it — rest, FDP, limits, currencies | Duty, Limits, Currency |
| before | what does it ask of my body — early start, late finish, the WOCL (the strongest fatigue predictors are the sleep before a duty and its overlap with the circadian low) | Duty: "EARLY / LATE / WOCL" muted beside the state |
| before | which aeroplane, which gate, is it here yet, who am I flying with | Flight & Crew |
| before | weather, NOTAMs, alternates | Airport, Briefing |
| during | how is the FDP going, when must I be on blocks, is a delay eating it | Duty (FDP left, latest IN, the estimate) |
| during | how long is the turn | Flight card: Turn ("0:45 · At WIII", amber under `MIN_TURN_MIN`, `turnBefore`) |
| during | the next airport's weather and runway | Airport |
| after | have I logged it | Flight card: IN "Not logged" amber an hour past its due (`unloggedLeg`); Logbook tile |
| after | rest until legal, the next report | Duty |

Not built, and why: a fatigue SELF-rating (KSS / Samn-Perelli) and sleep
tracking need input the app does not hold; hotel and transport are not in
the company reports.

**A tile is a SUMMARY of its section** (the owner, Nov 2026: "bringing what is
important to the table so the user doesn't have to go to the other tab"); its
card brings what that section holds that matters for the flight. The currency
card is the Currencies page (`currencySummary`, `lib/utils/dashboard/currency-summary.ts`,
tested) — the same names, figure and order — plus the one thing the page
cannot say: a document valid now that LAPSES BEFORE the chosen duty reports
("before this duty", amber; `lapseOf`). The legality model gives EVERY
document its own requirement: it used to fold all but the nearest three into
one "7 more" cell, which the card then drew as a document (the owner's report).

**The questions the tiles answer** (the owner, Nov 2026: a widget answers
without being opened, in few words, and grabs attention only when there is
cause): before a duty — will I be legal for it, and when is the earliest an
addition could start, and where does its FDP stand against its maximum (Duty
& FDP's line and strip); what are my limits, how much is left, and how much
close does the closest limit come, and which one is it (the limits tile's
ONE combined chart, `headroomAt`, in hours left; "how much later can this duty run" —
`delayMargin`, still in `lib/utils/dashboard/delay-margin.ts` — is no longer
shown: the owner, Dec 2026, found it "not very value adding");
are my currencies good FOR THIS DUTY, recency first; who is the crew and
how often I have flown with them; where am I going, what time is it there
and how far; what is the weather there ±1h of the duty's times there, and at
the aerodromes near it and along the way.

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

**Every face adapts to its SIZE, not only its box** (round 50; the owner: "at
smaller size, words get cutoff … widget should be less words, quick glance,
attention grabbing … use lesser words, diagrams, charts"). A face reads its
size in face units (`faceSizeOn`: columns in thirds of a phone's row — three
grid columns are 1.5 — rows off its real height, one grid row ≈ 0.5) and
takes a smaller VARIANT rather than truncating: SHORT is rows < 0.75 (one
grid row), NARROW cols < 1.25, ROOMY cols ≥ 2.5. Measured by putting each
tile alone at every size (no clipped text). What each drops:

| Face | As it shrinks |
|---|---|
| Flight (`flightFaceSize`) | the leg's lines 3 → 2 → 1, the gates under 2.5 cols, the crew strip names (with the seat; with the history 1.4 rows tall) → first names → none, the eyebrow without its weekday ("Leg 1/2" → "1/2"), the turn line without its "… ago" and, narrow, its "Arr …" (`compactLegLine`) |
| Duty (`DutyClockFace`) | figures 3 → 2 → 1, their captions one word under 2.5 cols (`compactCaption`: Rest, Report, FDP), the headline shorter ("Legal 22:00Z", `compactHeadline`) and smaller |
| Currency | measured (`currencyFacePlan`): six months or 90 days of dots with the closest under or beside them; too little room for dots and a name, the figures over their names side by side (3 / 2 / 1); "+1" in the label; a name too long for its figure's column is its CODE ("DG" for "Dangerous Go…", `CurrencyRow.short`) |
| Limits | one chart, the tightest limit, always; narrow: the next change goes and what is left stays top right; short: the chart thins, the figures keep their corners; "If Late" for the caption under 2.5 cols |
| Airport | narrow: the wind as "220/15G25" at the foot, no temperature, a hazard as an icon by the code |
| Days Off | the run as seven pills (amber at the seventh day, red past it), "Off <day>", "12/14d · 17/28d" where not short — a count short of para 5(4)(b) / (c) in its colour (red under 2 / 6, amber under 8), the edge's reason; the para 5 FINDING under them wherever there is room — wide, or tall (two lines narrow). The card colours the counts as the tile does |
| Logbook | the block flown and its span always; the flown / rostered bar with "+x rostered" where not short; the counts from three cells tall |
| Sun & Night | narrower than half a phone's row: no night minutes (the card's), the next sun event an icon and its time ("1:4", "night from 22:…" were cut), each take-off / landing its arrow alone (the ✈ wrapped over it); tall: up to six legs and the next sun event at each of the duty's last three airports |

**ONE CARD PER SECTION, no fact in two places** (the owner, Nov 2026). The
Status tile is gone: its annunciator led with whatever was most pressing —
"Rest until" over "Tightest 90-Day Recency 0/3" — and the duty tile and the
currency tile then said both again. Now the DUTY & REST card says duty and rest
only, in their own verdict (`PilotStatus.dutyState` / `dutyAction` —
`deriveDutyAction`: FDP exceeded, rest short, rest until, sector n of m,
standby, legal now), and a lapsed currency or a limit is ITS card's to say.
EVERY tile with cause for concern takes a red / amber EDGE (`Widget`'s
`tone`, a full-strength border with an inset ring — `tileTones`: the duty's
state or a later duty's short rest / FDP over its maximum; an airport of the
duty IFR / LIFR or with a hazard, or a destination whose favoured runway has
a tailwind; the currencies; the limits), and its REASON inside is in the same colour (the
owner: "instead of just an alert icon … the specific reason should be amber
or red").
The next duty's FDP moved from the duty card to the flight card (it is a fact
about that duty); the aeroplane's registration is named once, in the line
under the chain; the leg rows in the flights card carry no times (the chain
does), and the per-leg circles went (each leg's row opens it).

**Dark cockpit** (the owner, Nov 2026: "Airbus concept of dark cockpit. No
lights means it is good"). Nominal lights NOTHING on the flight page: no green
tick, no green wash, no green bar — a met requirement draws no icon (its row
keeps the icon's room), the tally shows only amber and red counts, a duty
that is fine has no state icon, a bar with room is ink (`RAMP.ok`), VFR is
muted text and draws no dot, the sector chain's progress is ink. Amber is
attention and red is action — and NO ALERT ICON anywhere on the page (the
owner, Nov 2026: "no need for alert icon … just highlight area of concern
with color change in border of widget together with the font color change"):
the tile's edge and the reason's own text carry it. The currency tile says
what is flagged past its rows as "+2" in the worst one's colour; the limits
tile has no tally (its bars and figures are coloured); a hazard in the sky is
the weather's own picture (fog, rain, snow, thunder) in amber.

**A STANDBY can be the duty** (the owner, Nov 2026: on standby "it is still
showing the other widgets that are not applicable"). The default duty is the
flight duty in progress, else a standby in progress (not called out), else a
standby before the next flight duty's report, else that duty; the header lists
standbys too ("SBY", "From …"). With a standby chosen the flight, Sun & Night
and Briefing tiles are not drawn (`STANDBY_HIDDEN` — no legs, no OFP, no
sunrise to fly through), no flight lookups are asked, the airport tile reads
HOME BASE (`DEFAULT_HOME_BASE`, the airport a call-out flies from; its TAF
lit over the standby and an hour past it, tagged "SBY") — as it does with
NOTHING rostered (it read "No duty ahead" over an empty cell; its METAR is
now whatever the roster holds — Dec 2026 audit) —, and the duty tile reads the
standby (`dutyClockView`'s standby branch: On / Next / Later Standby, "Not
called", its window on the strip filled to now; From / Left / Until), its card
adding Counts Toward Limits (para 6(7)'s 20%) and the 18-hour cap (6(2)(a)).
The tiles left out leave NO GAPS (the owner, round 52: "ugly gaps in the
grid"): `fillLayout` (`bento.ts`, tested) works the standby's deck out of the
pilot's OWN arrangement, never stored — the duty takes the flights' place
(the standby IS the duty) and every gap is filled by the tiles round it
GROWING into it, a whole row or column along an edge at a time; no tile moves
away or shrinks. Arrange shows the stored arrangement as it is (the empty
cells included) — it is the flight duty's home screen being arranged.

**A SIMULATOR day is a duty with no flying in it** (Dec 2026, the pilot's
audit), so it goes through the same field (`brief.duty.standby`, with its
`sessions`): the duty tile takes the flights' place and says "Simulator in
15:45", "2:57 left in sim", Start and End; the card adds the session, where
and the instructor, and **Open ›** to its entry. It was taken for a flight
duty: an empty "SIM" tile, an "FDP" of 4:00 it has none of, and "Off Duty"
while in it. A positioning-only duty's figure is "Duty", not "FDP".

**The Flight Deck is read along a TIMELINE** (the owner, Nov 2026: "instead
of timeline being shown on a flight card, and selection of flights turning the
pop up … a working timeline, similar to that of FDP, but … the look of the
timeline we have now. So we can scroll and select a duty. And the widgets all
work around the scrollable timeline … Limits also changes as we scroll").
`DeckTimeline` (`flight/deck-timeline.tsx`, model in
`lib/utils/dashboard/deck-timeline.ts`, tested) is ONE strip over the tiles in
the duty strip's look — its marks behind the bars; each rest solid to
its minimum, a short one red; each duty in LAYERS (the owner, Nov 2026: "a
better rework of duty period, flight duty period, flight sectors and max
FDP"): the DUTY report → off duty a faint box, the FDP report → last
on-blocks a solid-edged box over it, the legs filled inside it (planned in the
accent, flown in ink), and on a duty still to fly the Reg 14 MAXIMUM carrying
the FDP's box on, DASHED, at the same height and edges to the latest
on-blocks (the owner: "both to line up nicely"); an FDP past its maximum red
from it. The chosen duty and its rest are LIT and every other DULLED (opacity
0.4 — no ring; the owner: "the colour lights up instead of a highlighted
border"); now — built off the FDP page's own blocks
(`buildDutyTimeline`), scrolled sideways under a FIXED POINTER at its centre.
It is ONE GRID ROW tall (round 50: "make the timeline taller"). Its ticks are
DOM lines at their EXACT place (round 50: a repeating gradient blurred some
into soft bands; rounded one by one they stepped 1px the wrong way through a
zoom — the owner's "vibration"), and a minor line FADES in as its spacing
opens from 20 to 40px rather than popping in. It ZOOMS
(round 50: "need to be able to expanded and contract") — a pinch, ctrl-wheel,
or + / − — between `DECK_PX_PER_HOUR_MIN` 2 and `_MAX` 120 px an hour. A
pinch holds the time under the FINGERS (their midpoint) and a ctrl-wheel the
time under the cursor, as the FDP page's chart does, so a pinch also pans
(`anchorRef`, `placeAnchor`; the owner, Dec 2026: "timeline touch doesn't seem
responsive … FDP chart seem to implement it well"); the keys hold the pointer's.
The strip itself never re-renders for the pointer: only the few parts that
show it subscribe (`PointerLabel`, `DayLabels`, `NowChip`, `JumpButtons`), the
slider's value is written by the scroll handler, and the gesture's handlers
read the store (`getDeckPointer`) — it re-rendered every mark and bar on each
frame of a scroll. Its edges fade by two painted gradients over it, not a mask
on the scroller (re-composited with every frame it scrolls). It has NO END (the owner, Nov 2026: "an
infinite scroll to past and future"): it lays out a WINDOW of time round an
anchor day — `MAX_INNER_PX` (12M px) at the scale, eighty years at a phone's
default and eleven at the finest — and moves the window on to the pointer
whenever the pointer comes to REST in the outer fifth of it (`deckWindow`,
`needsRecentre`; at rest, so a fling is never cut short), when a jump lands
outside it (there at once, the duty chosen) and on every zoom (the window
narrows as the scale grows). Its marks are FULL-HEIGHT lines behind the bars
(a round tried a short ruler at the foot instead, and the owner took the long
ticks back): a faint one each MINOR interval, a firmer one with a figure under
it each MAJOR one, every midnight a bold 2px one where hours are written
between them (at a day a major only the dated midnights are firm) — a dated midnight reaching
up to its SHORT date ("28 Nov", no weekday) centred on it, each day, else
every second or seventh where the days crowd (`dayLabelEvery`), never under
the pointer's label (sized off its text). The dates are 10px, medium,
uppercase and tracked; the hour figures 10.5px (Dec 2026, the owner: "date
and time to be more obvious … larger yet look more minimalist and classy";
`TOP_PX` 22, `FOOT_PX` 16). The POINTER's label is one 12px line read
time-first: the day muted ("Now" in the accent), the time in ink and bold,
then after a hairline the OTHER clock muted — home base ("10:00 SGT") beside
Zulu, Zulu beside SGT (`otherClock`, the FDP page's rule; the owner:
"include local base time"). The figures are graded — midnight's
"00" in ink, the six-hourly ones firmer than the rest — and at a day a major
there are none (the dates say it). The intervals ADAPT to the scale
(`deckTicks`, tested at every half-pixel): the MAJOR (labelled) interval is
the shortest of 1h / 3h / 6h / 12h / 1d whose figures keep 28px clear of each
other — never a figure under the hour (the owner: no 15m / 30m labels) —
every third hour at a phone's default; the MINOR line the shortest of 15m /
30m / 1h / 3h / 6h inside it at least 20px apart and at most three to a major
(the owner: "still far too many ticks" — none between the three-hourly marks
at a phone's default).
Every interval divides a day and marks sit on clock multiples (`clockMarks`, each DAY counted from its OWN midnight — counted from one midnight at the window's far end, decades back, Singapore's 1982 change from UTC+7:30 put every local-time mark on :30 and the strip drew none once zoomed out: the owner's "local time breaks timeline interval"; a summer-time change re-aligns the same way),
so a zoom never shifts where 06:00 falls. A day OUTSIDE THE CURRENT YEAR
carries its two-digit year — "3 Jan 27" — on the dates and on the pointer's
label (the owner: "there is no way to tell which year it is"). The bars take
82% of the strip (up to 60px; the owner: taller bars). What is drawn — marks
and bars round the view, every bar cut to it (a rest of years ran the strip
past its window) — is held as an INSTANT (`viewAt`), not a scroll position:
a zoom moves every pixel but keeps the pointer's instant, so a window held in
pixels pointed elsewhere in the render the new scale landed in, and the frame
before the scroll event caught up drew nothing — the owner's "flashing when
zooming" (measured: 6 frames with no bar or tick in a zoom sequence, none
now). A < and a > at
either end JUMP to the first duty to report after the POINTER, or the last
to finish before it (`neighbourDuty`, PageUp / PageDown too) — never from
the duty chosen: in a rest that is already the next duty, and > skipped to
the one after it (the owner, round 52); a second press while a jump travels
steps on from where it is going. A jump lands at the duty's REPORT, or at
the END of its FDP once it is done (`jumpTargetOf`, the owner, Dec 2026: the
middle of a duty said neither when it starts nor how it ended) — a second
past the report and a minute short of the end, so `selectAt` picks that duty
and not the open one before it that reaches to its report; and when the
smooth scroll comes to rest on a whole pixel, the pointer is snapped onto the
target exactly. Dimmed where there is none:

| | Rule |
|---|---|
| the duty | the one under the pointer, else the NEXT after it (the one the rest is for), the later-starting where two overlap (`selectAt`); past duties too ("Past · …"). A duty whose END IS NOT KNOWN — begun, a sector not on blocks, no landing reported (`DutyBlock.open`, set by `withRunningDuties`) — reaches to the next duty's report (`choosableOf`): the gap after its bar is not a rest yet, so a scroll past it does not choose the next duty (the owner, Nov 2026: "decouple rest from duty … we can only safely go to next flight with in time logged or … landed and gate in"). A FLIGHT duty keeps the pointer an hour past its sign-off, until its rest commences (`FLOWN_LINGERS_MS`, `justFlown`; 27 Dec 2026): on blocks the deck went straight to tomorrow's flight, and with it who takes the aeroplane, PF / PM, the captain's signature. Its card then has **Rest After** — `setChosenDuty` is called only when the pointer crosses into another, so the page re-renders per duty, not per frame |
| the limits | `limitsAt` at the pointer, read per minute it moves through, only the limits tile re-rendering: the REGULATION's whole UTC days ending on the pointer's day, counted up to it (`rollingDaysAt`, `lib/utils/roster/rolling-at.ts`) — the oldest day's hours are FREED at 00:00Z when it leaves the window. It was the FDP page's continuous 14 × 24h window, which still held part of a day the rule had already let go, so a limit read exceeded that the freeing-up had cleared (the owner, Dec 2026). The FDP page's chart keeps the continuous line; at the end of each day the two agree. Amber from 80%, red at the limit. The label says the instant once away from now ("Limits · 17 Nov 00:29Z", the day alone in a narrow tile) |
| the look | minimalist (Dec 2026): a rest is a thin rounded line, solid to its minimum and faint past it; the duty and its FDP are rounded boxes (7px) in SOLID tones of the card (`DUTY_FILL` 13% ink, `FDP_FILL` 24% — the grid's lines stop at them instead of running through), the duty box with a hairline of its own so its part past the FDP (the post-flight half hour) reads in the dark theme too (the owner, Dec 2026: at 6% it was "almost hard to tell"), the FDP a soft hairline edge with a ROUNDED END of its own; on a duty still to fly the maximum is a dashed box of the WHOLE allowance, report to the latest on-blocks, that the FDP sits inside (one shared rounded start — the owner, Dec 2026: the FDP's end was "a straight line down" where a dashed continuation joined it); legs rounded, planned in the accent, flown in ink; duties not chosen at 35% |
| the pointer and NOW | the pointer is a 2px line in the accent over the BARS and `POINTER_REACH_PX` (7) past them each way (the owner, Dec 2026: "slightly longer"), no cap, at `pad` exactly (the owner, Dec 2026: the strip does not read to the minute, so a line its full height and a caret said no more); NOW is an inverted TRIANGLE (`NOW_MARK_W` × `NOW_MARK_H`) whose BASE is where the pointer line ends and whose tip points into the hours' row — so following now the pointer runs down into it (the owner, 22 Dec 2026: "the dot to be able to touch the line when it is now. But instead of dot use an inverted triangle. It can 'point' to a time"; before, a dot on the hours' line, "on-line with time axis") — in the ACCENT, the pointer's colour, edged in the card, both centred on their instants to the sub-pixel (`residual`); an hour figure within 15px of it gives way to it (the dot sat over "21", Dec 2026 audit). What is past is faintly shaded |
| now | it follows the clock until scrolled; let go within 10 minutes of now and it snaps home and follows again; the Now chip (`NowChip`) brings it back — a small accent capsule in the strip's top corner on the side now lies ("Now ›" / "‹ Now"), shown only away from now, the day labels under it left out; floated over the grid as a toast-like chip it hid the tiles and an open card (the owner, Dec 2026). Leaving and returning to the page KEEPS it where it was (the owner, Nov 2026: "it needs to remember last position") — following now if it was, held on the duty scrolled to if not; the page's activation no longer resets the pointer or the chosen duty. Each Now request is answered ONCE (a ref of the last one handled): the effect re-ran on every change of `placeAt`, i.e. every zoom, so after one visit to another tab each pinch threw the strip back to now (the owner, round 52). A zoom holds the pointer's instant |
| the stores | `hooks/use-deck-pointer.ts` — `pointer` (every frame), `settled` (after 140ms still), `nowRequest`; `hooks/use-dashboard-duty.ts` — the chosen duty id (the header's `publishDeckDuty` went with the header) |
| range | none — a window that slides (`deckWindow`, above; round 52 drew every duty and stopped two days past the ends, which the owner then asked to go on without end). Marks AND duty bars are drawn only round what is on screen (`shownBlocks`), so a career's duties are not all in the DOM; the day labels give way under the pointer's label (`DayLabels`) |
| a tap | anywhere on the strip — a duty, a rest, an empty stretch — brings the instant tapped to the pointer, smoothly (the owner, Dec 2026: "tapping on timeline should scroll to that position") |
| a duty RUNNING late | `withRunningDuties` (`duty-timeline.ts`, tested; the FDP page too): a duty with a sector not on blocks is still being flown — a sector off blocks with no IN is drawn to now past its scheduled IN, and once the planned FDP end has passed the FDP and the sign-off run on to now or to the landing a live source reported, by FLIGHT (`useLiveLandings`, add-only: keyed on the duty CHOSEN, the landing ended the duty, the choice moved on, the landing went with it and the duty ran on again — the owner's "constant flashing"); the clock alone never ends it — only the IN, that landing, the next duty's report or a day past the plan (`runningUntilMs`; capped at the FDP maximum + 3 hours it jumped to the next duty). So the pointer following now stays INSIDE the delayed duty and never passes on to the next (the owner, Nov 2026: "it should only move on to next when actual IN is recorded"); the rest after it starts an hour after the new sign-off, and the duty status counts rest from that landing too (`usePilotStatus`'s `restDuties`). Recomputed by the minute; the same array when nothing runs |

The header's duty MENU and the tile's strip are gone with it. `brief.duty.index`
is now steps from the DEFAULT duty — 0 now/next, > 0 later, < 0 past — and
every reader of "is this a later duty" asks `index !== 0`.

**The deck has a header like every page, and a card takes the GRID's place**
(the owner, Dec 2026: "the card takes over the space of the grid. And the
timeline is still accessible. Card can be collapsed anytime, and another
widget can be expanded" — after a tiling window manager):

| | Rule |
|---|---|
| the header | (SUPERSEDED, Dec 2026: no large title on the deck — see "No large title on the Flight Deck" above; what follows is the round before) the drawer at the top left, as on every page, and a LARGE TITLE, "Flight Deck", that slides into the bar as every page's does (the owner, Dec 2026: "pages to have title and able to slide into header, same behaviour as the other pages"; it was a static bar title, `useBarTitle`). `PageContainer`'s `fill`: the sheet is a full-height column whose room is the panel plus the title's dock, so DOCKED the tiles fill the panel under the bar exactly (the grid's box does not change as it docks) and UNDOCKED the grid's foot waits under the nav like any page's last row; it scrolls that far and no further. The sheet's content starts `pt-4` under its top like every page's. A tile opened while the title is UNDOCKED docks it first, in the tap (the page to its dock, the tile's box moved by the same amount, so the card still grows out of its tile): a card hangs from the bar, as the Summary's calendar and the header search do, and undocked it stopped at the nav with the grid's foot peeking out under it. While a card is open the page holds still (`overflow-y: hidden` on the scroller — the card is fixed, and the tiles it veils would slide out from under it) (the owner, Dec 2026: "flight deck — also have drawer button. It is okay to deck the timeline and everything else lower"). It had NONE on a phone (`useHeaderless`, a counted hold, now gone): the bottom bar then carried a drawer on the deck alone, so its tabs changed width between the deck and every other page and the highlight slid to the wrong place (the owner's "nav pill highlight is offsetted") |
| chips | ADD WIDGET and DONE are `ArrangeBar` (`dashboard-actions.tsx`), in the TIMELINE's place while arranging (`DeckChips`, floated over the foot of the grid, is gone). Return to Now is the timeline's own `NowChip` (over the grid it hid the tiles and an open card — the owner). The Now button, the Briefing button and `FlightDeckActions` are gone (a leg's briefing is the flights card's footer and the Briefing tile) |
| region card | `WidgetSheet`'s `region` — the grid's box (`[data-bento-scroll]`), read where LAYOUT puts it (`layoutRectOf`, `lib/utils/layout-rect.ts`: the drawn box less every transform above it) at the tap and at every re-read (`remeasure`: the return, a resize, a scroll, the deck changing size), the tile's box with it. Read as DRAWN, a re-read landing while the deck slid back in from a page a card led to (Back from FDP, Currencies, a briefing — `nav-from-left`, a tenth of the screen) stored the slid box, and the card stayed that far out to the left until it was collapsed (the owner's video, Dec 2026). The card grows from its tile to the grid's place, as tall as the grid and AS WIDE, on every screen (the owner, 26 Dec 2026: "it is not occupying full width of the grid. not as wide as timeline" — it was capped at 720px); the veil under it is solid, a hair wider than the grid and down to the screen's foot, or the tiles' amber and red edges showed along its sides. What is in it is laid out for that WIDTH, measured by the card (`card-width.ts`, `useCardWidth`; `@container/card`), never the screen's: every leg of the duty side by side from 270px each (`useCardLegsPerPage`), the airports from 340px each (`useCardStations`), tables in two columns (`CardTable`), the pilots beside the cabin, the dots beside their list, the limits chart beside the four limits, a leg a column in Sun and Briefing. No scrim over the timeline, no focus trap, no menu lock: the timeline above keeps scrolling and the card reads at its pointer. Collapse is a button in the title bar (`CardTitle`'s `onCollapse`), Escape or Back; it goes back into its tile. Another widget is opened by collapsing and tapping it — a row of the other widgets under the title bar (a dock) was built and taken out (the owner: "I don't need the carousel") |

**The pointer's clock ROLLS, and a changed gate is a PLATE** (Dec 2026,
the owner: "go ahead with rolling digits and changed-gate plates"). The
timeline's pointer label writes its times through `RollingText`
(`components/ui/rolling-text.tsx`) — the day's digits too: only the digits
that change roll, as the owner's reference scrub timeline does it (read off its
source): each digit a clipped slot (`.digit-slot`, 1.2em) in which the OLD
digit rolls out (112ms) as the NEW one rolls in (170ms), both travelling 85% of
the slot with a fade, on `cubic-bezier(0.23, 1, 0.32, 1)` — up as the pointer
moves on, down as it goes back; nothing on the first paint, none under reduced
motion. Every character sits on the slot's 1.2em line (`.digit-char`): on the label's `leading-none` line "Dec", "Z" and "SGT" rode above the figures (the owner, Dec 2026). The first round rolled only the new digit 55% with the old one simply
gone, which the owner found flat beside the reference. A gate
the deck has SEEN change in the last 6 hours (`lib/utils/dashboard/gate-changes.ts`
— `noteGate`, `gateWas`, kept 3 days per device in `ooo:gates-seen:v1`,
`hooks/use-gate-changes.ts`; recorded only for published gates, never an
expected one) is drawn as the old gate struck through beside the new one on an
amber plate (`.gate-plate`, `GateChip`'s `legId`) — a departures board's flap.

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

**The Flight Deck REACTS to a delay** (the owner, Nov 2026: "look for
opportunities to be more reactive to realtime changes … but do not crowd the
widget or card", "attention to the right place"). `flight/gates` now carries
the flight's LIVE times (`FlightGates.times`: the flight's own record's
estimated and actual times at any airport, else the tracker's), and `estimateDutyIn`
(`lib/utils/dashboard/estimated-in.ts`, tested) walks the legs in order — the
logbook's OUT / IN, else the source's actual, else its estimate, else the
schedule moved by the delay the leg before hands on or by the INBOUND
aeroplane's landing and its turn (`turnAt`) — to the duty's ESTIMATED IN.
What an estimate is worth (26 Dec 2026, the owner's TR537: "flight yet to be
flown but showing +24mins and giving me an amber caution"):

| | Rule |
|---|---|
| how long it takes (`lib/utils/flying-time.ts`, 27 Dec 2026; the owner: "late off blocks could result in arriving on time. We can use our flight time from brief along with estimated taxi time of previous flights … block time is an even more 'ballpark' estimate") | off blocks, the IN is the OUT + the taxi seen at that airport (the median of the last ten, leaning on 15 out / 6 in) + the OFP's flight time (else the route's last five in the logbook) + the taxi in; airborne, from the OFF; down, from the ON. The planned block only where neither is known. On the 16 flights with an OFP the typical miss went from 12.5 minutes to 6 (4 from the OFF); a hold is not in it (TR289, 47 more than planned). TR536 left 10 late and was in 10 early. A source's own arrival estimate still comes first once it has the flight airborne: on four Scoot flights of that morning it was within 2 minutes of the IN an hour or less out, this within 8, the block within 9. ONE answer: `flying` is laid on the flights not in yet by `useDeckFlights` (never stored; not on a diverted leg, nor a plan over an hour from the block) and read by `expectedIn` and `estimateDutyIn`, so the deck, the timeline, the FDP, the brief and Share Roster agree |
| before it has left | its schedule while the flying can still make it, never early, never past the block (`plannedArrivalMs`). A source's arrival then is its guess at the flying time, not a delay: TR536 was estimated out ON TIME and "in" 24 late, eight hours before it left. Off on the pilot's stamp alone, a source may only put the IN later |
| a leg off blocks (`legInLate`) | says "+0:12" beside its STA, and has the amber edge, only where it will be IN ten minutes late or more: a late OUT that makes its time up is no concern |
| an ARRIVAL that is the schedule over again | says nothing either (27 Dec 2026): TR536 had left 11 late and was still "in at 0105". On the owner's 44 flights 20 to 40 minutes late the schedule is 24 minutes out, the OUT and even the block 10 |
| a DEPARTURE estimated at the schedule | says nothing: it hid TR537's 45 minutes with TR536 in the air. Any other is believed, never before the aeroplane is in |
| a source's "actual" times (`liveTimes`, `lib/lookup/live-times.ts`; 26 Dec 2026, all 73 Scoot flights that had gone) | the trackers and the flight's record give the TAKE-OFF, never the OUT: read as one, 69 of the 73 were ten minutes late or more, where 35 were. The flight-status page has the OUT from pushback on (73 of 73, and within 5 minutes of the owner's own on nine flights), so `flight/gates` asks it for every flight due out: `times.actualDeparture` is an OUT, `takeOff` the OFF, `landing` the ON, `actualArrival` an IN. Without it, the OUT is the take-off less 15 minutes and the IN the landing and 6 (`taxi.ts`, the medians of the owner's 173 flights). A landing with no IN is shown as "ON" |
| still at the gate | due out, and the status page has not seen it go: no earlier than now (`times.atGateAt`) — TR435, 72 minutes past its time, was "estimated" on schedule by every source |
| CANCELLED (`saysCancelled`, `FlightGates.cancelled`) | only where a source says so and none has it going: "Live: cancelled" in amber on the leg's line and card, the tile's edge with it; **Record** (`CancelledPanel`) once the duty has begun, before that nothing to tap — the next roster says it. Never recorded by itself |
| the card's strip (`OooiNow`) | a time a source already has is muted in its place and takes no tap ("OUT Now" was lit two hours after TR536 had left); Divert is offered on it as on a logged OUT, "not going?" is not |
| what a late leg hands on (`delayHandedOn`, `running-duty.ts`, the timeline's too) | all of it across a turn of up to 75 minutes (51 of the owner's late arrivals left as late as they came in); ground time past that absorbs it |
| read at (`dutyEstimate`, `brief.duty.expected`) | the TAF's lit lines, alternates and the sun, at the hours the legs are now EXPECTED; `times` stay what is shown. The brief the same (`useExpectedTimes` → `atTimes`): weather, NOTAMs, SIGMETs, taxiways closed, the time there, engines off, "+0:50" on its card |
| RETIMED (`retimedTo`, `live-schedule.ts`) | the live schedule is not the logbook's: 18 of 18 of the owner's flights agreed at both ends, a week back to three weeks ahead, so a difference is a retime. "−0:30" on the tile, "Retimed 2220–0035Z · **Use**" on the card (`takeSchedule`, Undo); never taken by itself |

 It is said in four places, each only when it
matters: the flights tile's number line ("+0:35" in amber, `legDelay`, from 10
minutes) and its inbound line (amber when the inbound lands too late to turn
round, `inboundLate`), with the flights tile's EDGE amber; the duty tile's
strip (the unflown legs and the FDP drawn where they are now expected) and its
line ("Est. IN 0:40 to max" amber within the hour, "Est. IN 0:20 past max"
red — only a LIVE estimate speaks, `estimateConcern`); the duty card's
Estimated IN row. Lookups are
asked every 5 minutes within 3 hours of the duty and on it
(`useDutyLookups`'s `fast`), every 15 otherwise.

**A leg off blocks cannot land in the past** (`estimateDutyIn`'s `nowMs`,
Dec 2026 audit): on the duty IN PROGRESS only, a leg with an actual OUT and
nothing heard of a landing, whose estimate has gone by, is held at NOW
(`overdue`) and the legs after it pushed on — it read "Estimated IN 11:02Z ·
0:30 late" at 11:32 with the aeroplane still flying. The Estimated IN row
then says "Not down yet". Off the duty in progress no clock is passed: a past
duty not logged is not "landing now". The duty card's IN pair says **"Sch"
only of the SCHEDULE** — the last leg's scheduled IN, the STA the flight tile
prints (`dutyCore`); it read the OUT + the planned block once off blocks
("Sch 11:02Z" beside an STA of 10:32Z). The FDP BAR (`FdpBar`) draws the legs
still to land and the FDP where they are now EXPECTED, as the timeline draws
a duty running late; the figures stay the schedule's.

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

**The period controls belong to the summary page only.** The calendar button and
the period are meaningless on the legal page, so they are not rendered there at
all. On the summary page the period is a MENU that grows out of its button
(`ChoicePicker` with `morph`, the same surface as the + menu) — it used to be
pills that EXPANDED inline, and the left action group, anchored to the
viewport edge, then grew under the centred nav pill (the owner's iPad
screenshot: 7d / 28d / 1y running into Dashboard). A menu keeps the bar one
width whatever is open. The windows are also ON the page since 31 Dec 2026
(the hero's strip).

#### The legal page is ONE CONTINUOUS SURFACE

Not a stack of cards. Six glass cards with their own borders, radii and 12px
margins spend roughly 120px of a phone's height on separation alone, which is
the difference between this fitting and not. Sections are hairline `divide-y`
rules inside one surface — what an EFB page does, and why it can be dense
without being noisy.

Measured, with zero page scroll and zero internal overflow: **390×844 phone,
360×780 phone, and a 1180 desktop.** The surface is `max-h-full`, NOT `h-full` —
stretching it makes the one `flex-1` section absorb every spare pixel, which
left ~200px of empty grid under the last requirement on a tall phone.

The timeline redesign that replaced the ring gauge is **strictly shorter** than
what was measured (duty band ~152px → ~146px; the annunciator lost 2px of
padding), so the fit holds by construction. Any change that ADDS a row to the
duty band has to be re-measured on a 360×780 phone before it lands.

Four bands, in the order a pilot asks. There was a fifth — a header strip
carrying the date, a live clock and the phase word — and it is gone: a pilot has
a watch, and the annunciator below already carries the state.

```
⚠ CAUTION                                               ← master annunciator
  Rest short by 3:00                                    ← what to DO (the imperative)
  Tightest T/O 90d · 8d left                            ← the governing constraint (or "Also …")
OFF DUTY                            Last WSSS-VVNB-WSSS ← the duty band's eyebrow
  ▬▬▬▬▬▬▬▬▬▬▬▬▬▮░░░░░░▓▓▓▓▓                            ← ONE picture, a scale in TIME
  09:26          9:24            21:50                    (▮ = report, ▓ = rest still owed)
  REST FROM 16 AUG  SHORT 3:00   REPORT 17 AUG
  Next duty · FDP 10:35 of 12:15
  ●━━━━●━━━━○   WSSS   VVNB   WSSS                      ← the chain: this duty, or the next
CURRENCY                                                ← days that EXPIRE, urgent first
  ┌ ⚠ 8d ──────────┐ ┌ ✓ 118d ────────┐                  a GRID: figure over caption,
  │ T/O + LDG 90D  │ │ MEDICAL        │                  tinted only when flagged
  │ ▓▓▓▓▓▓░░░░░░   │ │                │
  └────────────────┘ └────────────────┘
LIMITS                                                  ← hours that REFILL, paired
  Duty  14d [▓▓▓ 74 ░░] 90h   28d [▓▓ 121 ░░] 180h
```

#### The FDP maximum is NEVER hardcoded

This is the one number on that screen where a wrong answer could put someone
over a limit. Under CAAS Reg 14 (Fifth Schedule) the maximum daily FDP moves
with report time, sector count, crew complement, acclimatisation and the
long-sector adjustment — a fixed "13:00" is wrong for most duties.

`DutyPeriod` **already carries** `maxFdpMinutes` and the `fdpTableUsed` that
produced it, computed by `calculateMaxFDP` when the duty period was built.
`duty-status.ts` READS that number; it does not invent one, and the panel prints
the table beside it so the figure can be checked rather than trusted. A duty
carrying no computed maximum shows a dash and "No FDP limit computed" — a
default is a number somebody might fly to.

**There is deliberately no 7-day duty figure.** CAAS imposes 14-day and 28-day
duty caps (Reg 12) and 28-day/12-month flight caps (Reg 107). Printing a 7-day
limit the regulation does not contain is worse than printing none.

#### Adaptive: the panel changes with the duty phase

`deriveDutyStatus` classifies `off` / `on_duty` / `post_duty` from the duty
periods' absolute UTC windows (with the past-midnight wrap), and the duty band
answers a different question in each:

| Phase | Leads with |
|---|---|
| `on_duty` | elapsed, FDP remaining against this duty's max, the meter |
| `post_duty` (≤3h after debrief) | the duty just flown, and time to next report |
| `off` | not on duty, and time to next report |

When two windows contain the instant, the LATER-starting one wins (a merged
overnight and a sector inside it; the pilot is in the inner one).

#### A PART-FLOWN duty is still a duty — read the plan, not just the record

This is the subtlest thing on the page and it was wrong. `mergeDutyPeriods`
prefers the LOGBOOK for any date that is not in the future, which is right for
the rolling and cumulative calculations — flown hours are the truth. It is wrong
for "am I still on duty": mid-duty the logbook holds only the sectors already
flown, so a two-sector day with sector one in the book produced a duty that
"ended" on arrival, and the panel fell straight through to a rest countdown
while the pilot was in the cruise on sector two. A four-sector day did it three
times.

So `deriveDutyStatus` takes the PLAN alongside the merged duty periods, and
where a plan duty overlaps a logbook duty and runs LATER, the duty is still in
progress. There are TWO sources of a plan and a pilot may have either or both:

| Source | Where it comes from |
|---|---|
| `FDPResult.scheduleDutyPeriods` | a roster import (`scheduleEntries`) |
| `FDPResult.plannedDutyPeriods` | **the flight rows themselves** (`buildPlannedDuties`) |

The second one is the load-bearing case and it was missed first time round.
`computeFDPResult` filters to `isFlownFlight` before building duty periods — so
unflown placeholders cannot inflate the cumulative totals, which is right — but
that also means a sector sitting in the logbook as `scheduledOut`/`scheduledIn`
with no OOOI contributes NOTHING. On a two-sector day with sector one flown and
no roster imported, there was no plan anywhere: the panel read "Roster Clear"
and counted down rest between sectors. `buildPlannedDuties` rebuilds the day
from the flight rows with each sector falling back to its scheduled times, and
it is used for duty shape and FDP only, never for cumulative limits.

The effective duty then takes:

| From the PLAN | From the RECORD |
|---|---|
| debrief, `sectorCount`, `route` | `flightMinutes` (what has actually been flown) |
| `maxFdpMinutes`, `fdpTableUsed` | `flightIds` (which legs are on blocks) |

The maximum comes from the plan because **Reg 14 sets the FDP maximum by the
sectors PLANNED, not the sectors flown so far** — a one-sector logbook duty
carries a one-sector maximum, and flying to that number would be flying to the
wrong limit. The sector chain comes from the plan for the same reason: it is
what makes a four-sector day show four legs with one complete, instead of one
leg and a finished duty.

A plan duty with NO logbook counterpart at all is also picked up, which is
every duty's first hour — the pilot has reported and nothing has landed yet.

**The duties AHEAD join the pipeline from the flight rows**
(`upcomingPlannedDuties`): every planned duty none of whose sectors has flown
and whose planned END is still to come — or, past it, that is still RUNNING
(reported, and before `runningUntilMs` — the next duty's report, else a day
past its plan, `lib/utils/roster/running-duty.ts`: a delayed sector, or a
scheduled IN corrected to an earlier time, made the duty vanish half an hour
after the planned end, and then, bounded at the FDP maximum + 3 hours, jump
to the next duty with nothing logged — the owner's reports, Nov 2026) — marked `isFuture` — a duty already
reported for with nothing logged yet is one of them (every duty's first
hours: with the REPORT as the cut-off, the FDP page dropped the duty in
progress and read "Rest · Next Duty 24 Nov" beside a dashboard reading ON
DUTY). Rostered flights are
scheduled LOGBOOK rows (`scheduleEntries` holds non-flight duties only), and
the pipeline builds duties from flown flights, so nothing past today reached
it: the FDP page read "Next · None scheduled" over a week of rostered
sectors, and the forecast, the chart's projection and para 4's look-ahead saw
no duty ahead. Future duties never reach the cumulative limits (those read
`!isFuture`). A date an older import put a schedule FLIGHT duty on keeps that
one.

**A PART-flown duty takes its plan in the pipeline itself**
(`completePartFlownDuties`). It was left to the dashboard's own plan — so on
the FDP page, the Legality Check and para 5, the duty ended at the first arrival:
the owner's WSSS–WBKK–WSSS on 7 Nov 26, between the sectors, drew one leg,
started a rest at BKI with a one-sector FDP maximum (13:00 for 12:15), and with
the next duty a week away read "18h at base after 9 days away" — a para 5(5)
violation on a turnaround. The record's duty takes the plan's shape (report,
debrief, sectors, route, maximum, flight ids — the timeline draws the rest as
scheduled) and keeps the record's flight minutes.

**The pipeline is ONE pure function, `runFDPPipeline`**
(`lib/utils/roster/fdp-pipeline.ts`): flights + roster + `nowMs` in, the whole
`FDPResult` out. `useFDPData` only caches it. It lived inside the hook and the
scenario suites assembled their own copy, which is how the part-flown gap got
past them; `fdp-pipeline.test.ts` runs the real one on the owner's day.

#### The FDP ends at the last ON-BLOCKS, not at the debrief

A duty period runs to being free of all duties, so its window carries para
7(2)'s 30 minutes of post-flight checks. The FDP does not. Keying the panel off
the duty window left it reading "Sector 2 of 2 · 2:58 FDP left" for half an
hour after the aeroplane was parked and both sectors logged.

`fdpEndOf` closes the active window at the last arrival once EVERY sector of
the duty is on blocks. Until then the duty is still running however far past
its planned debrief it goes — an unlogged sector is not a finished one, which
is what keeps a delayed duty from falling out of the panel early. That was
written here long before the code did it: `fdpEndOf` returned the PLANNED end,
so a late last leg still airborne read "Duty complete · Rest until …". It now
runs to now — the CLOCK never ends it (the owner, Nov 2026: "it should not
assume unless logged by user or gate in can be derived from fr24"; capped at
the FDP maximum + 3 hours it jumped to the next duty with the flight still
unlogged). Only the IN, a landing a live source reported (`useLiveLandings`,
merged into `flightArrivals`), the next duty's report or a day past the plan
(`runningUntilMs`) end it.

#### What the duty band says, and what it does not

The band is ONE INSTRUMENT reading a different scale per phase — eyebrow,
timeline, three captions, footnote, chain — not four layouts. `DutyBand` decides
the whole thing once into a `view` object; the JSX below it is flat.

| Phase | The question | The bar runs from … to | Caret |
|---|---|---|---|
| on duty | how much FDP is left | FDP window open → its Reg 14 maximum | — |
| off duty, duty ahead | will the rest reach the report | rest commenced → the later of legal / report | the REPORT |
| off duty, nothing ahead | when may I go again | rest commenced → legal | — |
| standby | how long am I committed for | window start → window end | — |

| | eyebrow (right) | the three captions | footnote | chain |
|---|---|---|---|---|
| on duty | `Table A · Max 12:15` | reported / flight / **FDP left** | — | THIS duty |
| off duty | `Last WSSS-VVNB` | rest from + date / **rest, min** / report + date | next duty's FDP of max | the NEXT duty |
| standby | activated or not | from / **left** / until | the rest clock, still running | the next duty |

**The second row is the one that needed a picture.** The off-duty question is a
COMPARISON between two instants on one axis — when the rest becomes legal and
when the next duty reports — and a ring has nowhere to put the second one. On a
line they are two marks, and a report landing inside the rest still owed is a
red band you see before reading a word. That is why the ring is gone.

**The gauges' hero number went with them.** `DutyGauge`/`RestGauge` printed the
rest countdown inside the ring while the annunciator printed it as the hero and
the lines printed "N to go" — three copies. The annunciator owns the one hero
line now, and it is `nextAction.headline`, which is the CONTEXTUAL form ("Rest
short by 3:00", "Rest until 04:36") rather than a bare countdown. Do not put a
raw countdown back in the annunciator.

Three readouts were removed earlier for the same reason and stay removed:

- **Elapsed** — a bare figure with no denominator, next to an FDP line that
  carries `of 12:15` and a bar drawing the same ratio.
- **"N to go"** beside "Legal from" — see above.
- **The last duty's LENGTH.** How long yesterday ran says nothing about whether
  today is legal. Its ROUTE is worth a glance (the eyebrow) and its END TIME is
  (the first caption); its duration is not.

**`RAMP.info` is not on the status ramp, deliberately.** A standby window
filling up is a magnitude, not a verdict — amber there would teach the reader
that the colour means the same thing as on a requirement cell, where it means
whether they can legally fly. `idle` is "there is no limit to draw".

**Next FDP** is what the next duty ASKS of you — its FLIGHT duty period, report
to last on-blocks, against its own Reg 14 maximum. Measured to the DEBRIEF it
would carry para 7(2)'s 30 minutes of post-flight checks and overstate the very
figure the maximum is compared against, so `DutyPeriod.fdpEndTime` records the
last on-blocks and `plannedFdpMinutes` is measured to it.

**A rest's minimum is said as its RULE — "10:00 + night", "12:00" — never as
the span to the instant it is met** (`restMinimumText`, from
`earliestLegalRestEnd`'s `minimumMinutes` / `withNight`). They differ whenever
the wait is for the local night: rest from 10:04Z needs 10 hours AND a night,
which is not in until 06:00 SGT (22:00Z), so the span is 11:56. Printed as
"Min 11:56" the owner read it as the rule taking 4 minutes off 12 hours (18 Nov
26). The dashboard's duty band and card, and the FDP page's state row, rest
labels and details all say the rule; Legal From says when.

**Rest is worked BACKWARDS from the next duty.** "Legal from 04:36" on its own
says little: what a rest period has to be depends on the duty AHEAD as much as
the one behind — para 4 asks for 24 hours inclusive of a local night before a
duty that touches the window of circadian low, and 3(1)(c)/(d) scale it with the
duty just flown. So the comparison shown is the rest AVAILABLE before that duty
against what THAT duty needs. "Legal from" survives only for the case with no
next duty, where there is nothing to work backwards from.

**A Zulu clock shown BESIDE the pilot's own, or read off a Zulu document**
(the timelines' second clock, a NOTAM's validity) goes through
`formatZulu`: 24-hour with its Z whatever the 12-hour setting. `formatInstant`
in 12-hour form carries no Z, so "07:38 PM | 11:38 AM" read as two local
times (Dec 2026 audit).

**Every point in time goes through `formatInstant`** (`lib/utils/tz-format.ts`),
which joins the display settings that govern a clock: `useZuluTime`,
`timeFormat` and `clockSeparator`. The page cannot disagree with the rest of the
app about what time it is — **including the annunciator**, whose headlines name
clocks ("Rest until 04:36", "Report 21:50", "On standby to 18:00"). Those are
built in `pilot-status.ts`, which is PURE, so the formatter is **injected**:
`buildPilotStatus({ formatClock })`, wired by `usePilotStatus(recency, now,
display)`. It used to build its own `Intl.DateTimeFormat` in device-local
24-hour with a colon, so a Zulu-configured pilot read one convention in the hero
line and another two lines below it.

**Nothing is shown to the second.** The tick aligns to the minute boundary and
holds there — a 1Hz clock re-rendered the whole panel sixty times for every
change a reader could see, and seconds on a rest clock with hours to run are
motion for its own sake.

**A STANDBY gets the off-duty card, not its own.** It is a duty, so it must
never read as off duty — but the question it raises is the same one off duty
raises, "am I legal and for what", so it keeps the rest clock running beneath
it as the band's footnote. Its own window IS what the bar draws — the standby is
the thing in progress — but on `RAMP.info` rather than the status ramp, because
how full a standby window is says nothing about whether the pilot is legal.

#### Annunciator, governing constraint, next action

`pilot-status.ts` joins the standing requirements with the duty phase. Three
states on the ECAM vocabulary the reader already has — `CURRENT` / `CAUTION` /
`ACTION REQUIRED`, each with its own icon, never colour alone. An `unknown`
requirement is a caution, not a fourth colour. **An exceeded FDP outranks every
standing requirement** — it is the only thing on the page happening right now
rather than being true today. Outstanding REST also raises an otherwise-clear
pilot to CAUTION: rest lives in the duty state, so it is not one of the
requirements the verdict is drawn from and the annunciator has to fold it in.
Not while ON DUTY: the rest clock then counts the rest owed AFTER the duty in
progress, nothing to act on yet, and it used to lead the panel mid-duty ("Rest
until 20:05Z" over a duty with a sector still to fly).

The state also tints the surface (`TONE.glow`) — a soft wash bled into the top
of the panel, so it takes on the mood of its own state before a word is read.

- **The governing constraint, not a count.** "12 / 12 current" is noise: a pilot
  does not need telling about the eleven that are fine. When something is
  flagged this is the most pressing flagged requirement; when nothing is, it is
  **the nearest EXPIRY**. It must NOT fall back to the fullest rolling limit —
  that was the first version's rule and it reported "Flight 1y 604 / 1000h",
  41% used with roughly six months of headroom, as the tightest constraint on an
  otherwise clear pilot. A limit REFILLS; a currency EXPIRES. That is why only
  `currency` requirements carry `daysUntil`.
- **The second line never repeats the headline** (`PilotStatus.also`). When
  the headline IS the governing requirement's remedy ("3 takeoffs required"),
  "Tightest 90-Day Recency 0/3" under it and a cell reading 0/3 below was one
  fact three times — while a second problem (an expired document) showed only
  as a cell to be found. The line then reads "Also DG expired — renew · +1
  More", most pressing first; with one problem it names the requirement
  without its figure; "Tightest …" is for a headline about something else
  (rest, the duty, a clear pilot).
- **The next action states the REMEDY, not the reading** — "2 landings
  required", not "landings 1 / 3". Phrased in `legality.ts` where the shortfall
  is actually in hand (`Requirement.action`). Triage order: something wrong with
  the duty in progress → rest → the binding requirement → the next report →
  nothing required.

#### An EMPTY logbook is not a lapsed pilot

With nothing logged, 0 / 3 recency raised ACTION REQUIRED on the very first
screen a new user saw. Recency is not ASSESSED then (`logbookEmpty` in
`buildLegalityModel` leaves the cell out), and a clear verdict becomes the
NEUTRAL `getting_started` state — "NO FLIGHTS YET · Add your first flights" —
off the status ramp like an `unknown` cell, because nothing has passed either.
Anything that can be judged still is: an expired document on a fresh install
is ACTION REQUIRED. `logbookEmpty` is only true once the flight read has
LANDED, or a pilot with thousands would see it flash while it loads.

#### A FAILED read is not a clear one

The other half of that rule. When the FDP pipeline throws (`useFDPData`
returns `failed: true`) or the flight read errors, the panel used to see empty
duty periods and no flights and read **CURRENT** — the most dangerous wrong
answer on the page. `buildLegalityModel` takes `unavailable: ("duty" |
"logbook")[]` and adds an `unknown` requirement for each ("Duty limits
unavailable — check manually"), which the annunciator reads as CAUTION. A
logbook read that errored is also never `logbookEmpty`.

#### Nothing on this page navigates by default

A cell opens its detail in the DETAIL panel (`RequirementDetailPanel`, as
`req:<id>`) — the owner's main / detail rule — beside the page on a tablet and
as the overlay on a phone. Either way the dashboard stays where it was: no
route change, nothing to navigate back to. The deep link lives INSIDE the
panel, a deliberate second step rather than the accidental result of a tap.
The detail used to unfold under the currency grid, inside the one surface that
has to fit a phone's height.

#### CURRENCY and LIMITS are separate bands

They are two different kinds of thing and sorting them into one urgency-ordered
grid is what made the first version unreadable:

| Band | Question | Unit | Behaviour | Form |
|---|---|---|---|---|
| Currency | am I qualified and recent | DAYS | expires | a GRID of cells |
| Limits | how much have I used | HOURS | refills | a BAR per window |

They take the shape their content asks for. A currency is a name and a number
of days — one small fact, so a set of them reads as a grid at a glance. A limit
is a fraction of something, which is a bar. Forcing one form on both is what the
separation exists to avoid.

- **Recency is ONE requirement, not two.** Takeoffs and landings are two halves
  of one question, and as separate urgency-sorted cells they did not even end up
  beside each other. The cell answers with the binding half; expanding shows
  both counts and the lapse date.
- **A currency cell is a FIGURE over its CAPTION** — the duty band's `Scale`
  vocabulary, so the two bands read the same way instead of each inventing an
  arrangement. Two-up on a phone, three at 26rem, four at 44rem: this is the one
  `flexible` band, so every row it does not spend is headroom on a short phone
  (measured: ~92px against the old column of rows' ~104px, and far more legible).
- **Only a FLAGGED cell is tinted.** The ramp means met / close / not met, so
  tinting the met ones green too paints the whole band and leaves the one thing
  needing attention nothing to stand out against. The icon still carries the
  state — colour is never the only carrier.
- **Beside the page, the panel opens the cell that matters by itself.** On a
  tablet with nothing chosen, the legal page selects the most pressing
  currency cell (flagged first, else the nearest expiry) programmatically
  (`explicit: false`, as Settings does) — the panel said "Select a
  requirement" beside a page that already knew which one. A phone opens
  nothing by itself.
- **A requirement's "To Do" is a REMEDY or it is not shown**
  (`RequirementDetailPanel`): "SEP expires in 5d" under "Now 5d" over
  "Expires 15 Nov 26" was the figure three times. "DG expired — renew" and
  "2 landings required" stay.
- **ONE cell is open at a time, in the detail panel**, with a ring left on the
  cell it belongs to where the panel is beside it. The open requirement's ID is
  held (the selection), not the requirement, so the model rebuilding every
  minute refreshes the panel rather than closing it.
- **(The legal page's band.)** On the Flight Deck's limits tile the bars are TIGHTEST FIRST instead.
- **Limits are PAIRED by what they limit** — Duty over its 14d and 28d windows,
  then Flight over 28d and 1y. That is how the regulation is written and how a
  pilot holds it; four independent rows sorted by urgency scattered the pairs.
- **Hours LEFT are rounded DOWN** (`hoursLeft`, legality's "Remaining"): the
  tile read 452h where the card read 451h (it truncates); headroom is never
  overstated, and both now agree.
- **A limit with room in it is NEUTRAL** (`LIMIT_WITH_ROOM`). All four bars
  were status green, 3% used and 60% used alike — the met cells' rule broken
  one band down. A bar is grey until its state is caution (amber) or fail
  (red), and the icon arrives with the colour.
- **Rest is NOT a currency.** It is a property of the duty just flown, so it
  lives in the duty band (`DutyStatus.rest`). Among a column of expiry dates a
  live countdown read as a different kind of thing — because it is one.

#### The duty band and the sector chain

The band shows the timeline and its three captions. The chain of stops it
used to carry (`SectorChain`) is GONE (removed Nov 2026, dead since the
Flight Deck's tiles): where the pilot is in a duty is the flights tile's day
bar and its leg pages. `deriveSectorLegs` survives as the active duty's
`legs`, which the flights tile reads when the logbook has none.

**The bar's tone is STATED by the caller, never derived from how full it is.** A
nearly full FDP bar is a warning; a nearly full REST bar is good news. Deriving
the colour from the fraction painted a fully-rested pilot amber.

**The rolling limits are NOT repeated in the duty band.** They were printed
there and again in the limits band — the duplication the rework removed.

#### The live clock and hydration

Everything the 1Hz tick drives — the header clock, the rest countdown, the duty
figures — is marked `suppressHydrationWarning`, **on every text-bearing node,
because the attribute does not inherit.** The offset name is the one that
actually bites: Node's ICU renders `GMT` where the browser renders `GMT+0` for
the same zone, so it mismatches in production even when the clock value agrees.
The tick is gated on `usePageActive` — the dashboard is keep-alive, so an
ungated interval re-renders this panel every second for the rest of the session
while the user is somewhere else.

`usePilotStatus` buckets `now` to the MINUTE before rebuilding the model: the
model changes state on minute boundaries, so rebuilding it 60 times a minute
computes an identical answer 59 times, while the seconds are read straight off
the clock by the component.

### The Summary Page

One column at every width, in the order the questions get asked
(`components/experience/experience-summary.tsx`):

| | Block | |
|---|---|---|
| 1 | `PeriodSummary` | what the period came to, large; day / night; then **28d · 90d · 6m · 12m · Total** with what each holds, which ARE the period control (a tap makes the page that window). The header's menu has these, 7 days and months and years by name; the calendar any range |
| 2 | Not Signed Yet | the one thing here to do |
| 3 | `PeriodFlights` | the period's flights, each opening beside it. Not under Total: that is the logbook |
| 4 | Flown As, Conditions, Takeoffs & Landings, Approaches, Types, Engines | `FigureSection`: the period and the Total. Under Total the other column is the last twelve months |
| 5 | Logbook Years, Before This Logbook, Share | a year opens its months, a month becomes the period, seen from the top |

A period is worked out once (`windowFrom`), for the strip, the page and the
totals alike.

#### No repetition — what was removed and where it went

The old dashboard printed several things twice. Each now has exactly one home:

| | Was | Is |
|---|---|---|
| 90-day recency | a chip in the T/O card **and** the alerts bell | ONE requirement cell, legal page |
| FDP utilisation | the limits stack **and** the bell | the limits band only — the duty band's copy was removed |
| Rest until legal | a pill in the limits stack **and** the bell | the duty band's timeline; the annunciator states the imperative, not a second copy of the figure |
| Currency expiries | the bell only | document requirement cells |
| Recent T/O–LDG events | its own list under the flight list | gone — it was the flight list |

The bell (`AlertsDropdown`) is therefore scoped to **import notes only** — the
one alert class neither page otherwise shows, and not a legality question —
and it is on the SUMMARY's header only: the Flight Deck carries none (the
owner, Nov 2026: import notes are not a question before a duty). Since 26 Dec
2026 it counts the flight details to check too (`useFlightChecks`), the newest
few by name.
**A COMPARISON is not a note** (`openImportNotes`,
`lib/utils/roster/discrepancy-kinds.ts`): the PF/PM and day/night comparisons
are a standing record kept whichever way the pilot decided and never
"resolved", so counting them made the bell read 18 over changes the pilot had
already approved. They live on the Discrepancies page's Comparisons tab. A
note is named by its type's label (`DISCREPANCY_TYPE_CONFIG`), never the code
(`pilot_flying_mismatch`), and each line of the bell opens its own flight or note, under To Check.

#### Charts: only where there is something to plot

- The hero is a **figure, not a ring**. The ring it replaced was metered against
  a hardcoded 100-hour maximum, so 48 hours in a week and 48 hours in a year drew
  the same arc. A ratio needs a real denominator; period block hours have none.
  It is written H:MM like the rows under it. It uses **proportional figures** — `tabular-nums` gives every digit the width
  of a zero, which reads loose at display size. Tabular is for columns, and for
  the legal page's CLOCKS, which would otherwise shift sideways every tick.
- **Day/night IS drawn** — it partitions the block time, so it has a
  denominator. Two fills with a **2px surface gap** between them; no stroke is
  drawn around either, and the two keys beside it are the legend (identity is
  never colour alone).
- **The status ramp is RESERVED**: green / amber / red mean met / close / not met.
  Role and type hours are quantities: plain figures, no bars (the bars went with
  the merge; a figure beside its total says the share).

#### A flight row opens the flight in the detail panel

The list exists because the pilot is reading the period as a whole, so a row
never NAVIGATES — it opens the flight (`FlightForm`) in the detail panel, the
way a flight opens anywhere else, with the period still in place beside it or
under the overlay. It used to unfold eight fields under itself; the panel has
the whole record. The dashboard page owns that half of the panel and the
clearing; the legal page writes its own `req:` selections.

### Smoothness — the Oct 2026 performance pass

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

### Ambient: the app is already where the pilot is (Nov 2026)

Three places where the app knew the answer and still made the pilot find it:

- **The logbook OPENS AT NOW** (`logbookNowIndex`, `lib/utils/logbook-now.ts`).
  The list is newest first, so every rostered flight sits ABOVE the last one
  flown: with a month ahead it opened on a flight three weeks away and the one
  being logged today was thirty rows down. On its first rows of a mount it
  scrolls so the NEXT flight to fly (the earliest unflown one dated today or
  later; a leg with OUT and no IN counts) is at the top, what was just flown
  beneath it, the rest of the roster a scroll up. Once per mount, never over
  a selection (`revealFlight` owns that), index 0 — as before — when nothing
  is ahead. It waits for the calibrated row height, so the offset is exact.
- **The flight form points at the next time to stamp** (`nextStamp`). On a
  flight dated within a day of today, the first of OUT / OFF / ON / IN still
  blank carries the PRIMARY NOW; the others stay outline. Four identical NOW
  buttons were four things to choose between at the moment the pilot has the
  least attention to spare. Its accessible name says so ("Out now, next").
- **The tablet's dashboard panel opens the cell that matters** (see
  "CURRENCY and LIMITS").
- **A past sector with no times is a GAP, and every page says so**
  (`isUnloggedPast`, `lib/utils/logbook-now.ts`). A flight whose UTC ARRIVAL
  day has ended (an overnight sector keeps until its own arrival day is over)
  with no OUT/IN is not "scheduled" any more: the logbook card drops the
  accent and reads "not logged" in amber where the block time sits, the
  calendar draws it amber, and the legal page carries a
  `Not Logged` CAUTION requirement (`LegalityInput.unlogged`, the last 90
  days, oldest first) whose remedy is "Log TR491 (7 Nov)" and whose panel
  opens the flight. An unflown sector counts toward nothing, so a missing one
  quietly understates recency and the limits — it drew in the accent, as if
  still ahead. Simulators are never flagged (a session may record no times).
  "Today" is the UTC half of `useDayKey()`'s key (`utcDayOfKey`), and the key
  is ZERO-PADDED (`dayKeyOfDate`): it was "2026-12-3", which sorts after
  "2026-12-22", so on the 1st–9th of every month the whole roster from the
  10th to the 29th read "not logged" (the owner, 3 Dec 26) — and the crew
  history dropped those flights from "next together".

**Decluttered in the same pass:** a comparison card no longer explains itself
in a sentence under every row ("Your entry is on record…") — the held side is
lit; only an accepted card's days-left line stays. The Summary's "Sim" figure
shows only for a period that had a session. The light theme's
`--status-warning` is an OCHRE, oklch(0.54 0.135 65): amber TEXT clears 4.5:1
on a caution cell's tint and still reads as amber (at hue 85, L 0.5 it was
olive and read as black beside the ink — the owner, Dec 2026); critical is an
orange (0.55 0.17 40) between it and the red, and a caution cell's figure
reads `text-status-warning`. For the same reason a LIGHT palette's accent
carries 1.6× its seed's chroma (to 0.22, within the gamut) and Graphite's
hue is 258 — a low blue at the seed's chroma was a navy that read as ink.

### Hardware: keys and a tick (`lib/utils/shortcuts.ts`, `lib/utils/haptics.ts`)

| Key | Does | Where |
|---|---|---|
| `1`–`4` | the nav's tabs, in the pilot's own order (`useHardwareNav`) | everywhere |
| `/` | opens the header search | logbook |
| `N` | new flight | logbook |
| `↑` `↓` | the flight above / below the open one | logbook, split layout, focus on the list's side |

- **ONE gate, `isShortcut`**: no modifier held, not in a field / wheel /
  editable, no dialog or menu open, not already handled. A new shortcut goes
  through it and into the table in `shortcuts.ts`.
- A keep-alive page listens only while it is the ACTIVE route.
- The arrows stand down when focus is inside the open flight — there they
  scroll the panel and turn a wheel.
- **`haptic(weight)`** is the one way to vibrate: `tick` (moving between things,
  any press), `tap` (NOW, a switch, Save), `thud` (a delete). Only ever inside
  the gesture that caused it, and one result the pilot waits on: a photo's times
  landing in the form. Nothing buzzes on its own.
- **Why nothing was felt** (31 Dec 2026, the owner's second report; read off
  Chromium's and Android's own source). The page can only ask for LENGTH: one
  pulse at the phone's default strength, tagged as MEDIA. A Pixel's motor takes
  6–8 ms to start and turns about once every 6 ms; 6 was not felt. At
  30 / 45 / 70 it was felt, "a tad too much", then "I want the shortest vibration
  for the tick and strength be the least" (1 Jan 2027). A pulse this short never
  reaches full swing, so the shortest IS the weakest: Light, the DEFAULT, is
  12 / 16 / 24, Medium 16 / 22 / 32, Strong 24 / 34 / 50.
- **The phone can refuse, and does not say so** (`vibrate()` still answers
  true): ringer on Silent (Chrome's rule: a native app still ticks), Battery
  Saver, Media vibration off. So Settings › Display Options › On This Device has
  **Vibration** (Off / Light / Medium / Strong, per device: motors differ) and
  **Test Vibration**, a buzz nobody could miss, which then says what blocks it.
  Not shown where there is no motor to ask (an iPad, a desktop).
- **Every control answers a press** (`answerPresses`, from `NativeFeel`): a tick
  on the click of any button, link, tab or menu row, unless what it did has been
  felt already in that press. A finger only. A swipe's action ticks on its lift.

### The Logbook's Virtualized List

`components/flight-list.tsx` uses `@tanstack/react-virtual` with dynamic
measurement, and there is one non-obvious rule holding it together: **every
flight card must be the same height.**

When a measured row turns out taller or shorter than `estimateSize`, the
virtualizer keeps the view stable by programmatically scrolling by the
difference — and a programmatic scroll **cancels an in-progress momentum
scroll** on touch. Jumping into the middle of the list and then scrolling UP
walks through rows that have never been measured, so the correction fired on
almost every row: the list stopped dead and needed another swipe, over and
over.

Three things keep the delta at zero:

- **The gap between two cards is `ROW_GAP_PX` (2px, the tiles')**, the same as
  every other card list's `pt-0.5`. It was 8, which read as separate items rather than
  a list. It is the row wrapper's bottom padding, and the list's bottom spacer
  subtracts it, so the last card still rests on the shared line.
- The two optional rows in `flight-card-body` reserve their line (`min-h-[1.25em]`,
  which is `leading-tight` at their font size) so a flight with no aircraft or
  no crew is not a shorter card. **Do not drop those** — a variable row height
  brings the corrections straight back.
- `estimateSize` is **calibrated ONCE** from the first row that lays out (it was
  104 against a real 110), and after that nothing is measured at all. Not
  measuring is the point: the virtualizer can never discover a size it did not
  expect, so it can never correct the scroll offset, and the list's total height
  stops changing as you scroll (measured: a constant 13376px, where it used to
  creep upward as rows were measured). One-shot for a second reason too —
  feeding every row's measurement back into the estimate is a `setState` in a
  ref callback, and two rows disagreeing by a fraction of a pixel ping-pong it
  until React tears the page down with "maximum update depth exceeded".
- `getItemKey` keys the size cache by **flight id**, not index — keyed by index
  the cached heights get misattributed the moment the list changes, so a delete
  or re-sort hands row N whatever used to be there.

Measured after the fix: jumping to the middle and scrolling up 40 steps
produces **zero** scroll corrections.

**The airports, aircraft, crew and roster lists follow the same rules**, through
ONE hook — `useCalibratedRowHeight` (`hooks/use-calibrated-row.ts`), which the
logbook uses too. The three reference lists measured every row
(`ref={virtualizer.measureElement}`), and on the airports list (~29k rows) a
four-flick fling spent ~370ms at 4× in the virtualizer: each new size rebuilds
the measurement cache for EVERY row. Their cards are two truncated lines — the
crew card's second line is a no-break space when empty, the aircraft card's
description truncates instead of wrapping — so one measurement is exact.

**`getItemKey` must be a STABLE function** (`useCallback` on the list). The
virtualizer memoises its measurements on `getItemKey`'s identity, so an inline
arrow is a full pass over the list on every render — and the page re-renders
on every scroll-driven range change. Measured on the airports fling: the page's
render 108ms → 15ms inclusive.

**One A–Z rail and one pinned group for all three** (Dec 2026 audit — each
page carried its own copy): `useAlphabetRail` (`hooks/use-alphabet-rail.ts`)
lights the letter of the first row on screen as the list scrolls and answers a
tap on a letter (★ the pinned block, else `scrollToIndexSettled` to the letter's
first row, the scroll not moving the lit letter while the rail drives it); its
`letterOf` is a module-level function per page (`railLetter` of the ICAO, name
or registration; `null` for a pinned favourite). `PinnedSection`
(`components/ui/pinned-section.tsx`) is the Favorites / Recent group above the
alphabet: a caption and its tiles, as any other group.

### The month calendar is BARS — one calendar everywhere (Nov 2026)

The owner's model was a desktop calendar app: a grid of day cells with what
each day IS laid over it as bars. `LogbookCalendar` draws that for the logbook,
the roster and the dashboard alike, on the calendar's raised panel; the layout is
`lib/utils/roster/calendar-bars.ts` (pure, `calendar-bars.test.ts`), the data
`useCalendarSpans` (the logbook's flights + the roster's duties, in the display
zone).

| | Drawn as |
|---|---|
| a flight inside one day | that day's cell, full width, ONE line: "248 WMKP" — no airline designator (`shortFlightNumber`) |
| out and straight back | ONE bar, "248/9 WMKP", named for the turnaround (`isReturnOf`: the very next flight, the reverse route, the same airline, within 8h) — a four-sector day of two returns is two bars, not four and a "+1" |
| a flight or timed duty across midnight | from the MIDDLE of its first day to the MIDDLE of its last — half of each cell |
| all-day duties on consecutive days with one code | ONE bar ("Paternal Leave", "LOFF"); leave reads its description, other duties their code |
| a bar leaving a week row | continues on the next row, its cut ends square |

- **SIX week rows, always, and compact** (`WEEK_ROWS`; a row is a 12px day
  line + three 12px lanes + 1px — 49px). A calendar that grew and shrank a row
  as the months turned moved the list under it, which the owner called
  disruptive; at 62px a row a phone showed two and a half flight cards under
  it. Measured at 390×844 with no status-bar inset: the panel is 342px and 4.1
  cards show under it (3.5 at 360×780). The header row's controls are 28px
  tall, their hit areas grown to 36px by a pseudo-element.
- **THREE lanes per day, one line each — or TWO lines where there is room**
  — the owner's reference fits three items a day and ten characters ("TRxxx
  WARR") on a line. Inter is wide: those ten characters are ~53–58px of 9px
  type and a phone's day is ~46–51px, so a label is CONDENSED horizontally by
  exactly what it needs (`lib/utils/text-fit.ts`: canvas `measureText`, cached
  per label, `scaleX` with a floor of 0.7, re-measured once the web font
  loads) rather than set in a second typeface. A flight whose label would be
  condensed past 0.85 takes a SECOND line instead ("456/7" over "WMKP") —
  but only where the lane under it is EMPTY across its whole range
  (`layoutWeek`'s `wantsTwoLines`; the lanes are packed one line each first,
  so taking a line can never push another item out of sight). Where neither
  fits, the number alone. Measured: no label clipped at 390, 360 or a 1180
  two-month layout. What a day has past three lanes is counted beside its
  number ("+1"). Clipped at the floor, never ellipsed — "TR56…" loses the
  digit that says which flight.
- **A day keeps or drops its one-line airports TOGETHER.** Decided per bar, a
  triangle read "100", "101 WMKP", "102 WSSS" — one label a hair wider than the
  next. A two-line bar is not part of that decision.
- **A PANEL calendar, not a calendar on a panel — and what is written on it is
  SOLID.** Every item is a bar (`barTone`, `DUTY_BAR`, `HUE`) whose hue is
  MIXED into `--on-surface` (`color-mix`), so nothing behind the glass shows
  through it. Another month's bars fall to a faint tint with muted ink, never
  `opacity` (that let the glass through). A round of bare coloured text was
  rejected by the owner: neighbours in one lane ran together. Bars leave a
  3px gap (`BAR_INSET_PX`).
- **Two WEIGHTS, by what the logbook is FOR** (the owner, Nov 2026: it is a
  flight log; duties explain the roster and help recall the flying). LOUD —
  filled in their hue with dark or accent ink: a FLOWN flight (the accent),
  a SIMULATOR (teal) and a STANDBY (amber, a commitment that can become a
  flight). Outlined — a 1px inset ring over a light tint: a flight still TO
  FLY (the accent: outlined = not yet) and a past sector NOT LOGGED (amber,
  a gap). QUIET — a 12% tint with `text-muted-foreground`: ground, training,
  positioning, other, and every rest day. It was the other way round: every
  duty sat at a 30% tint with saturated text while a flown flight was a pale
  wash, so a month of days off out-shouted the flying. Quiet is FILL and
  weight, never contrast — every label measures ≥ 4.5:1 in both themes.
- **REST days are ONE hue** (green): a day off and every leave — annual,
  sick, parental — on the calendar and on the list's duty cards alike
  (`isRestDay`, `lib/utils/roster/duty-runs.ts`). LOFF grey beside leave green
  read as two kinds of day.
- **Another month's days are SHADED, not painted** — a translucent darkening
  (`bg-black/[0.14]`, `/[0.45]` dark) the glass shows through; a solid fill
  read as a slab under the calendar (and `/[0.07]` was too faint to tell the
  month apart). They are TAPPABLE: the calendar moves to that month (a pair
  two months, unless it is the other pane) and the day is chosen.
- **No circles.** In-month day numbers are the label ink (`--on-surface-label`),
  another month's faint. **TODAY** is a 2px accent RULE across the top of
  its day — the calendar's one solid accent mark — over a soft accent wash,
  with its number bold in the accent ink. **The chosen day** is an INK
  outline (2px `--foreground`) drawn in a layer ABOVE the bars, so a bar
  through the day cannot hide it, over a light lift, number bold ink. Ink,
  not the accent, because an accent outline is a flight still to fly; and a
  grey fill on grey glass (the round before, with a badge) was "as good as
  nothing". A range's ends are bold numbers on the selected-thing fill.
  "Today" follows the clock (`useDayKey`), so a calendar left open overnight
  moves it.
- **The grid is ONE tab stop per month** (the chosen day, else today, else the
  1st) and the ARROWS move between days, a week up or down
  (`onGridKeyDown`); past the month's edge the calendar moves with the focus.
  Every day a tab stop put 42 presses (84 with two months) between the header
  and the list. The focus outline sits INSIDE the day
  (`outline-offset: -3px`): outside it, the row's paint containment cut it off.
- **Today is on both calendars.** The dashboard's moves to the month that
  holds today and chooses nothing (a tap there is one end of a range).
- **Two months are a fixed odd|even pair on every page** (`pairStart`,
  `lib/layout/panel-mode.ts`). The dashboard anchored on the period's end as it
  was, so a December end showed Dec|Jan and a step moved it out of phase; it
  snaps now, except while the wheels are up (the month being chosen is the
  left pane) — closing them snaps it, on the logbook as on the dashboard (the
  logbook left a wheel's February as Feb|Mar, and every step after it out of
  phase).
- **The wheels take a touch WebKit sends as non-cancelable.** The library
  started a drag only on a cancelable `touchstart` (and settled only on a
  cancelable `touchend`), and on the owner's iPhone the calendar's wheels did
  not move at all — iOS delivers a touch as non-cancelable when it has not
  routed that region's listeners synchronously. The patch drags whatever the
  flag says and `[data-rwp]` carries `touch-action: none`, so the page cannot
  pan under the drag either way.
- **The grid runs to the glass's edges but for its RIM** (`RIM_CLEAR_PX`,
  2px on the sides a pane reaches and the bottom) — a dual pane's right half
  ruled off from its left — and its bottom corners follow the glass's
  (`cornerRadius` less the clearance), so a lit corner cell follows the
  material's curve. Flush to the edge, a duty bar running off a week row, a
  range's fill or the chosen day's ring sat over the rim (a ~2px ring painted
  UNDER the contents) and the calendar lost its edge there.
- **The day's width is read in a ResizeObserver** (`data-cal-week` /7), never
  in a commit, and each week row is `contain: layout paint`.
- **Bars take no taps.** A tap is the DAY's, which the page scrolls to.
- **The header is the MONTH on the left** — "November 2026", the month bold
  and the year light, the control that opens the month/year wheels — **and
  the tools on the right**: Today and the **Duties** menu.
- **Duties is ONE control with three states** (`useDutiesView`, a per-device
  module store): Hidden / On Calendar (the default) / Calendar and List. The
  combinations are not equal — the month with its roster while the list shows
  flights alone is the common case; duty cards in the list with the
  calendar's duties hidden is one nobody asks for — so two independent
  switches (the round before) offered a useless state and made the common
  case two taps. A page with no list beside it (the dashboard) offers Hidden /
  On Calendar. Simulator sessions are logbook entries and show in every
  state.

### The roster IS the logbook, with its duties on (Nov 2026)

The roster drew the logbook's flights anyway, and a flight could be added on
one page and a duty only on the other — so there is ONE page, `/logbook`. Its
list (`FlightList`) takes the roster's duties as cards among the flights
(`buildLogbookRows`, `lib/utils/logbook-rows.ts`) when the calendar's
Duties menu says "Calendar and List" (`useListDuties`). There is no duties
button in the logbook's header any more: the one control lives where duties
are looked at.

| | Rule |
|---|---|
| order | one newest-first list: a duty sorts as a flight would — UTC date, then report time against the flight's out time, a whole-day duty last in its day; on a tie the flight first. A flight's place never depends on whether duties are shown |
| the card | `DutyCardBody`: the flight card's four lines and its HEIGHT (the list positions every row at one calibrated height — measured 102px both): date column, report — length — release (UTC, as the flight cards), the code with its icon, the description, "Called out HH:MMZ" for an activated standby. Told apart by the duty type's colour on the date and code and a stripe down its leading edge — at the calendar's WEIGHTS: a standby keeps its full colour, every other duty the muted ink and a softer stripe (`DUTY_CARD_TONE`), so a run of days off does not out-shout the flights |
| runs | consecutive whole-day duties with the same kind, code and description are ONE card ("3 days … to 14 NOV"), at its last day; a swipe bins the whole run and Undo brings it back. The calendar draws a run as ONE bar by the SAME rule (`groupDutyRuns`, `lib/utils/roster/duty-runs.ts`): a day off or leave is the whole day whatever window it carries, a same-day duplicate folds in, the description is whitespace-folded |
| a run is a PERIOD | it opens as one (`dutyRunOf`): From / To move its ends, its fields change every day of it, and its DAYS are listed under it — tap a day to change only that day (`duty:day:<id>`, `dutyDayKey`), swipe one to remove only that day. A new duty can be entered over several days at once |
| selection | a duty is `duty:<id>` (`dutyRowKey`) — its period —, one day of it `duty:day:<id>`, a new one `duty:new:<date>`; the shell renders `LogbookDutyPanel` for any of them, as it renders `FlightForm` for a flight id |
| + | with duties hidden, a new flight in one tap; otherwise a menu — Flight or Duty (on the calendar's chosen day, else today; nothing is written until saved) |
| search, ↑↓, calendar | search terms match a duty's code, description and kind; the arrows step through rows of both kinds; a calendar day lands on the first row COVERING it (`scrollToFirst`, `rowCoversDate`) |
| `/roster` | a redirect to `/logbook?duties=1` that carries a selection across; `?duties=1` (the dashboard's duty links) turns the duties on and drops itself |

**The roster still stores ONE ENTRY PER DAY** (`lib/utils/duty-period.ts`),
and a period is how the pilot sees and edits those days, not a different
record. The company report lists each day on its own row; a re-import matches
each day by date + code (`bulkUpsertScheduleEntries`); each imported day has a
derived id (`duty:<date>:<code>`) so two devices importing one report land on
one record; and paragraph 5 counts days off one at a time. A period save is a
PLAN over its days (`planDutyPeriod`): a day it keeps is patched only where it
differs, a day it lost is binned (soft), a day it gained is created — or, when
the same duty (type + code) already sits on that day, adopted rather than
doubled. One consequence to know: a re-import still re-creates a day the
report carries that the pilot changed to another code, because the report is
the authority on whether its duty exists.

Roster is in no nav, tab picker or keep-alive list; a stored "roster" tab is
folded into Logbook (`normaliseNavTabs`, `lib/utils/nav-tabs.ts`), as Account is
into Settings. FDP lights the Logbook tab.

### ONE Calendar Panel (`components/calendar-panel.tsx`)

The logbook and the dashboard were already rendering the same
`LogbookCalendar`; what made them look like two different calendars was
everything AROUND it. `CalendarPanel` owns that wrapper now, and a page
supplies only what genuinely differs — the logbook picks a single date, the
dashboard picks a range.

| | was (dashboard) | is (both) |
|---|---|---|
| open | spring-in floating card | collapsing height on `PANEL_MOTION` |
| width | `max-w-md` | the full panel width |
| radius | 24 | 20 |
| material | its own surface | transparent inside the panel's surface |
| dual month | never | when the layout allows |
| month picker | a second "MMM YYYY" label in the ACTION BAR | the calendar's own header (`onHeaderPress`) |

That last row is the one worth stating twice: the action-bar month label is
exactly what the logbook removed for saying the same thing twice, and it was
what grew the left action group into the centred nav pill. The dashboard still
had it.

**It is the TOP OF THE SHEET** (the owner, Dec 2026: "edge to edge … so it
forms a smooth continuation"): no side inset, the sheet's colour
(`.calendar-sheet` sets `--on-surface` to `--background`, and the
`--on-surface-*` mixes are re-declared on it so they mix against that face),
its top corners the sheet's radius under the band's fillets, its bottom
corners the panel's 20px with the surface shadow over the list.

The calendar stays MOUNTED, its box at `height: 0` while closed so its natural
height is always measurable, and `onNaturalHeight` reports it — which is what the
logbook's list spacer reserves, and the dashboard's summary too
(`DashboardCalendarSpacer`). **Both pages PUSH their content; neither floats
the calendar over it.** The dashboard's used to float, and the period's hero
figure read through the calendar's glass between the day numbers.

**A range fills its DAYS** — square cells in the accent (`--on-surface-accent`),
the ends the selected-thing fill (`--on-surface-active`) with bold
`--on-surface-active-fg` numbers. It was the soft tint (today's too), and the dashboard's chosen period
read no stronger than one lit day. The
per-week-row capsules it used to be drawn as went with the edge-to-edge grid:
every other lit day (today, the selected one, another month's) is a whole cell
between the day rules, and a capsule inside them read as a different control.
The **absorb** logic stays in the logbook
(`handleCalendarHeight`): only the ResizeObserver moved.

### The Logbook's Floating Panel (the calendar)

The calendar lives in an absolutely-positioned stack at `--chrome-top`, and
the list reserves its height in its `topSpacerHeight` (the search moved into
the header, Dec 2026 — "The header", below). Two things make that work:

- **`overflow-anchor: none` on the list scroller.** Growing the spacer is how
  the panels push the list down. Browsers' scroll ANCHORING exists to stop
  exactly that: when content above the viewport grows it bumps `scrollTop` by
  the same amount so the view doesn't move. The result was that opening the
  calendar pushed the list only when it happened to be scrolled to the very
  top, and the compensating adjustment was reported as a downward scroll —
  which is what hid the nav pill. With anchoring off the push is identical at
  every scroll position (measured: 358px at scrollTop 0, 600 and 1500, with
  `scrollTop` unchanged).
- **The list is PUSHED on a transform, not by an animated height**
  (`useFlipPush`, `hooks/use-flip-push.ts`). The spacer takes its new height
  in ONE layout; the content after it starts where it visually was and slides
  home on a WAAPI transform, the delta read in a ResizeObserver callback
  (after layout, before paint — no flash, no forced layout). Animating the
  spacer's height re-laid out and repainted the whole list every frame — half
  the calendar's cost: measured at 4×, calendar open 9 → 3 frames over 33ms,
  close 4 → 1, paint 329 → 154ms. The dashboard's summary spacer does the
  same. `absorbSpacerDelta`'s no-animation case passes `animate: false`.
- **One clock, and no height animated** (Dec 2026, the motion rules). The
  calendar's box takes its height in ONE layout and the calendar SLIDES on a
  transform (`.cal-panel-in` / `.cal-panel-out`, `--cal-h`): down out from
  under the header opening (`PANEL_MS` 240 on the panel curve), back up
  closing (`EXIT_MS` 180), the box keeping its height until the slide ends
  (`phase` in `CalendarPanel`, `onAnimationEnd`; under reduced motion the
  animation is 1ms so the end still fires). The list it pushes moves on the
  same clock and curve (`useFlipPush(…, PANEL_MS, PANEL_EASE, EXIT_MS)` —
  growing on the panel time, shrinking on the exit), so the calendar's foot
  and the list's top are one edge. It was a 300ms height transition on
  `MORPH_EASE` (a layout of the panel on every frame). Stowed (`visibility:
  hidden`) once closed; never animated on a mount that starts open.

**The calendar follows the list by the row at least HALF on screen**
(`FlightList`'s `handleScroll`: the first row whose card midpoint is at or
below the line the rows pass under — the scroll offset less `topGapPx`, the
open space above the first card). It took the first row with ANY pixel left,
so a card all but gone under the calendar still named the day, and it ignored
that gap. The day changes as the next card takes over that half, in both
directions.

**Search is the HEADER's search** (`HeaderSearch`, Dec 2026 — it was a
token field in a floating panel under the bar, with chips that ANDed). Typing
filters live; one query of several words matches when every word is inside
some field ("TR647 WSSS", below), which is what the stacked chips said.
Closing it clears it, because a hidden filter quietly narrowing the logbook is
the kind of thing you don't notice for ten minutes.

**A term is matched SQUASHED, not exactly** (`lib/utils/logbook-search.ts`,
`logbook-search.test.ts`). Both sides are lowercase letters and digits only,
so "9vnca", "9V NCA" and "9v-nca" all find 9V-NCA; a flight number drops its
leading zeros and is also findable by its digits ("TR0288", "tr 288", "288");
the route is a field of its own in both codes ("WSSS-WICA", "sin kno"); the
date in the forms a pilot writes one ("7 Nov", "07 nov 26", "2026-11-07",
"nov 2026"). A term of several words that matches nothing whole matches when
EVERY word is inside some field ("ming tan", "wica wsss") — except when a word
is a bare day number, or "8 Nov" found TR288 in November. The haystack is
built once per flights array (`flightSearchFields`), so a key costs only the
comparisons.

**A search answers what a pilot asks** (25 Dec 2026; "Bali", "ILS 20R" and
"unsigned" found nothing, and a count said nothing of the hours):

| | Rule |
|---|---|
| places | an airport's name, city, state and country, handed in by the page (`SearchKnowledge.placesOf`, read only while the search is open). A word of FOUR letters or more, or every captain Tan is also Tan Son Nhat |
| tags | matched WHOLE, never inside a word ("signed" is in "unsigned"): an approach's type, runway and both together, `signed` / `unsigned`, `pf` / `pm`, the role, `locked`, `autoland`, `nightlanding` — the flown ones only on a flight that was flown |
| people | the crew card's own spelling too (`cardNameOf`): a report cuts a name at 20 letters. Cabin crew by name |
| exact first | `findEntries`: where the text IS some entry's whole field (a captain called Ng, flight 288), those are the answer, not Teng and 2880 |
| a date | "7 Nov" is that day: it matched 17 and 27 Nov (`DAY_FIRST`) |
| what it came to | "6 flights · 11:32" (`searchMinutes`: block flown; for a search of simulators alone, theirs) over the list, STICKY under the header (`headerContent`). It was a count inside the field, which on a phone left no room for the text |
| scroll | the results start at their top; cleared, the list goes back to where it was read |
| `?q=` | the same search from elsewhere, applied with no keyboard: All Flights on a crew card, an airport and an aeroplane (`AllFlightsLink`), a type of approach on the Summary |

The category tabs (Flight / Aircraft / Airport / Crew) are **gone**. They were
a precondition rather than a refinement — with none active `filteredFlights`
ignored the query completely — and once a term matches any field, stacking
terms expresses everything the categories did without the mode.

### The Split's Panels and the Calendar's Width (Dec 2026)

The panels RESIZE FREELY and the detail can be STOWED (the owner, Dec 2026,
after the Claude app: "have a more flexible one will be useful instead of
restricting it for the user … able to 'stow' the detail panel, and for the
detail panel to pop out again when we select a card"). It was a
two-position toggle (one month or two), because a free drag grew the
calendar's square days, and its height with them, under the flight list.
The bar calendar's rows are a fixed height now, so a resize changes only
its width.

- **Floors:** each panel at least a phone wide (`SINGLE_MONTH_PX`,
  `DETAIL_MIN_PX`, 360), given to the library as percents of the container
  (`mainMinPct` / `detailMinPct`, `desktop-layout.tsx`), never over half.
  The layout is remembered (`autoSaveId`).
- **Stowing:** the detail is `collapsible` to 0 — dragged past its floor,
  or by the divider's button (› stows, ‹ brings it back; stowed, the button
  sits inside the screen's edge). The detail's header region goes with it
  and the main region takes the row. A record opened explicitly while it is
  stowed brings it back (`expand()`).
- **The divider** is a drag handle (`hitAreaMargins` coarse 10px, short of
  the year rail beside it). Its LINE runs inside the panels only, from under
  the band and the sheets' rounded tops to a little over the foot
  (`.split-handle::before`) — down the whole height it ran up beside the
  header's buttons and was cut off by the fillets. The header's main region
  ends 12px short of it (`--header-main-w`) and the detail's starts 16px past
  it, over its own large title.
- **The calendar** keeps its behaviour at every width: it pages UP AND DOWN,
  one month at a time, or a pair once the main panel is `DUAL_MONTH_PX` (600)
  wide (back to one 24px under it, so a drag on the line does not flicker).
  The mode is set in the main panel's own ResizeObserver callback, a drag
  included. A month follows its panel's width up to `MONTH_PANE_MAX_PX` (420,
  ~60px a day) and centres beyond, so days never stretch into flat strips.
  A phone's calendar is uncapped.

- **The calendar BESIDE the list** (the owner's pick of three, Dec 2026:
  "Calendar beside the list" — after Fantastical's iPad sidebar calendar,
  whose schedule follows it). Once the main panel is `SIDE_CALENDAR_PX`
  (760) wide — the detail stowed, or the divider dragged — the logbook's
  calendar is a COLUMN down the panel's left (`SIDE_CALENDAR_COLUMN`, 40%,
  340–420px) from under the bar, always open, and the list fills the rest,
  synced both ways as before. The column is a STACK of months
  (`components/month-stack.tsx`; the owner: "a vertical carousel like
  calendar, each month is an 'object' … it should eventually settle/snap so
  each month 'object' doesn't get cut off") — one card a month, as many as
  its height shows (three upright), scrolled freely and snapped so a month's
  top rests at the column's top (`snap-y snap-mandatory`, `snap-start`). Each
  card is a `LogbookCalendar` in `stacked` mode (no swipe or wheel of its
  own; its header the month's name alone), and Today and Duties sit once
  above the stack. The month on top is the calendar's month, reported when a
  scroll settles; a month set from outside scrolls the column and reports
  nothing back. 25 months are drawn round an anchor that moves when a settle
  lands near the edge. The header
  loses its calendar button there (nothing to toggle) and the list's top
  spacer makes no room for it (`calendarOverList`). Back under 736 (24px of
  hysteresis) it is the panel over the list again, open or not as the
  pilot left it. The mode is `usePanelSideCalendar`, published with the
  month mode by the shell's ResizeObserver.

(What follows is the two-width design it replaced, kept for its reasons.)

The main panel had exactly **two** widths and the divider between the panels was
a **toggle**, not a drag handle (`ResizableHandle`'s `toggle` prop). A free drag
always ended snapped to one of the two anyway, and on the way there the calendar
grew continuously and flipped its layout mid-gesture, which read as the panel
breaking rather than resizing.

**A dual pane is `MONTH_PANE_PX` (284), a single month `SINGLE_PANE_PX`
(336)** in the split layout — the dual panel minus the gutter, halved, minus a
pane's padding; and the single panel minus the same. They used to be one
width because the cells were SQUARE, so a month's width was its height and a
wider single month made the width toggle resize the calendar under the flight
list. The bar grid's rows are a fixed height, so that reason is gone: the two
modes are the same height at any width, and a single month on a tablet now
has the phone's ~48px days instead of the pane's ~40 (the owner's "desktop
differs from mobile"). On a phone the calendar is uncapped.

The pane width is only half of it: the calendar also carries exactly ONE header
row (the date selector) in both modes. When the caption lived on each pane
instead, a single month came out 12px shorter than a pair.

**The mode itself comes from the LAYOUT, not from a measurement**
(`lib/layout/panel-mode.ts`). The page used to derive `dualMonth` from its own
ResizeObserver, which necessarily lands a frame or two after the panel resized —
and in those frames the calendar rendered the OUTGOING mode at the INCOMING
width. That is the flash on the collapse. The layout publishes the answer in the
same callback that resizes the panel, so the switch happens in one commit
(measured across the whole collapse: the calendar samples a constant 290px).

A phone has no dual mode to match, so `paneMaxWidth` is left at the wider
default there and the calendar uses the width it has. Without ANY cap a single
month stretched to fill the wide panel — 7 columns of 84px, the grid going from
313px tall to 519px — for the frames between the panel resizing and the
dual-month switch catching up, which flashed a giant calendar.

In **dual-month** mode the two panes are a FIXED pair: odd month on the left,
even on the right (Jan|Feb, Mar|Apr, …), anchored by `pairStart()`. The pair
holds while the top flight card is in either pane and jumps a WHOLE pair when
it leaves — never one month at a time, which is what made the old carousel feel
arbitrary. A swipe or wheel step therefore moves **two** months in dual mode
(`stepMonths`); stepping by one would swap which side each month lands on and
put the pairing out of phase.

**ONE date selector for the whole calendar**, above the grid(s), and it is what
opens the month/year picker. The action bar used to carry an expanding month
label as well, which said the same thing twice and was the thing that grew the
left action group into the centred nav pill; per-PANE captions were the same
mistake at a smaller scale — with two panes that is two captions saying half a
thing each. One header row also keeps single and dual the same HEIGHT for free.

**The month/year picker is two WHEELS, inside the day grid's own box.** Month
and year, the app's wheel (`@ncdai/react-wheel-picker`, as the date and time
pickers) on a capsule strip of `--on-surface-fill` (`wheel-fill-panel`) — what
iOS's inline date picker turns its grid into when its month is tapped. It
replaced a 4×3 grid of month capsules under a year stepper, which the owner
rejected twice: a year away was a tap per year, and it read as a web form.

- It is LIVE: each settled spin moves the calendar (and the logbook's list)
  through `onMonthSelect`, and the picker stays open. The date selector, its
  chevron flipped, is what closes it.
- On a phone it replaces the grid (in FLOW but hidden, so the box keeps its
  height). In the DUAL layout it takes the RIGHT pane and the left pane keeps
  drawing the month being chosen — the owner's layout, now without the clip:
  the wheel's rows (`WHEEL_ITEM_PX` 34 → ~218px) are what keep it inside a
  dual pane's ~255px grid. Measured at 1180: wheels 106–324 inside a panel of
  52–342.
- The years run 70 back and 5 ahead of today and the viewed year.
- It mounts only while open: a wheel is ninety rows of 3D-transformed text.

**Nothing in the header reaches a floating panel hanging from it.** The
calendar and the search field sit at `--chrome-top`, which is where the
header's band and its tap target END (see `ChromeBand`). They used to reach
past it — a 16px fade tail and a tap strip under the buttons — so the header
had to step aside for an open panel (a hook, `useFloatingPanelUnderHeader`, a
mask cut to the panel's shape); with the band ending at the bar there is
nothing to step aside, and the hook and the mask are gone.

### Chrome Overlays (`components/ui/chrome-overlays.tsx`)

- **`ChromeBand` + `SheetCorners` — the header is a SOLID band and the page a
  rounded SHEET under it** (the owner, Dec 2026, after the Claude app:
  "instead of blur header at the top, follow image 1 and 2"). `ChromeBand` is
  `--chrome` from the top of the screen to `--chrome-top`, rendered by the main
  shell's header and the phone's detail overlay (`desktop-layout.tsx`).
  `--chrome` is a PALETTE token (`lib/theme/palette.ts`): a step DARKER than
  the ground in the dark, the card's white in the light, so the header
  controls (`--chrome-control`) read on it in both. Measured off the Claude
  app's own screens (the owner, 30 Dec 2026: "lighten the dark sheet to match
  Claude's"): band #0b0b0b (L 0.15), sheet #191919 (0.213), a card on the sheet
  #252525 (0.265), a tile on the band #1f1f1f (0.24), header buttons #2f2f2f
  (0.305) — and Graphite is those lightnesses in its own faint blue (band
  #090a0d, sheet #17191c). The sheet was 0.19, read off a video, and 0.13
  before that with the band at 0.07: one black on a phone.
  `SheetCorners` (`.sheet-corners`, two radial-gradient fillets of
  `--chrome`, `--sheet-radius` 27px — the reference's corner) sits at
  `--chrome-top` in EACH panel — the main panel (inside the shell's HEADER on
  a phone, so it travels with a route transition), the detail panel, the
  overlay — so whatever scrolls under the bar passes through a rounded mouth,
  and a split layout rounds each panel's own corners. A sheet standing below
  its large title has a HAIRLINE along its top and round its corners
  (`--sheet-edge`, the border token; the reference's is one device pixel): an
  INSET shadow on the `.page-sheet` (it follows the radius and tapers down the
  sides). The hairline is the sheet's OUTER EDGE and it is ALWAYS there (the
  owner, Dec 2026: "imagine the sheet is the shell having outer border …
  the border of the sheet shouldn't disappear when scrolled"): below a large
  title it is the `.page-sheet`'s own; DOCKED (the scroller marked
  `data-sheet-docked` once the title is in the bar) the sheet's copy is
  dropped and the MOUTH draws it — `.sheet-corners::after`, the same inset
  shadow on a box of the same radius at `--chrome-top`, which does not
  scroll, so the content scrolls INSIDE the shell under its edge. The same
  line in the same place, so nothing changes as the title docks; the dock
  distance is read off the boxes (`getBoundingClientRect`), not whole-pixel
  `offsetTop` (the title's line box is 34.56px), which docked the sheet half a
  pixel off the band's foot. A page with no large title (the logbook, the
  Flight Deck, the flight form) has the mouth's edge at all times. (A round
  before had the docked edge removed — "it should not be there in the first
  place" — as a line that appeared only when the title arrived; it is now
  the one edge, before and after.) While a panel's large
  title still stands over its sheet (`html[data-title-open-main|detail]`, set
  by `header-title.tsx`) the fillets are NOT DRAWN at all (`visibility:
  hidden`): the sheet's own top is the edge then, below the band. Drawn,
  they sat over the sheet's corners as it rose its last few pixels — its
  border vanished as the title settled into the bar — and over the flying
  title. They take over the frame the sheet
  reaches the band, exactly where its corners are. On a phone the shell
  header's fillets sit UNDER its row (`z-0`), so the flying title (in the row)
  passes over them. A page with a large title
  (`PageContainer`, `DetailFormPanel`) paints its scroller
  `.chrome-ground` (`--chrome` over its top half, the ground under its bottom
  half, so a rubber-band at either end shows the colour that belongs there),
  sets the title on it and opens its content in a `.page-sheet` (the ground,
  rounded top): unscrolled, the sheet starts under the title; scrolled, its
  own corners rise into the fillets and the two become one. EVERY titled
  page can scroll its title into the bar, and a page whose content fits
  scrolls exactly that far and no further (the owner, Dec 2026: no "free
  play" in the sheet once the title is docked): the title's container
  (`data-title-room`) takes a min-height of the panel plus the scroll at
  which the title docks, set by `header-title.tsx` (`fitRoom`, re-read when
  the panel resizes). It was a fixed `min-h-[calc(100%+4rem)]` — ~14px past
  the dock, so a short page kept moving once its title was in the bar. A page without a
  large title (the logbook, the flight form, the Flight Deck) is all sheet:
  the fillets alone round its top.

  **The spacing is the reference's, measured** (a phone, css px): the bar is
  `--bar-h` 4rem — 10px, the 44px controls, 10px (it was 4 / 44 / 4; 3.25rem
  stays from 720px up, where the nav pill shares the row) — so `--chrome-top`
  is the status bar + 64. The large title is 28.8px (`text-[1.8rem]`,
  `leading-[1.2]`), 3px under the band (`pt-[3px]`, ~20px from the controls'
  foot to its capitals), 16px from the edge (`px-4`, the drawer's edge), and
  12px over the sheet (`pb-3`).

  `--chrome` is also the status bar's colour: the palette's `groundHex` (the
  name stayed) is the band's hex, and the boot script points
  `<meta name="theme-color">` at it (`DEFAULT_GROUND` #090a0d / #eeeff0;
  `offline.html` carries the dark one). Android's NAVIGATION bar is the
  manifest's, and takes the SHEET's colour — see PWA Details.

  It replaced `ChromeFade` — a progressive blur under a darkening veil — and
  with it every `backdrop-filter` on the header: a solid band is one paint.

- **`ElasticPull`** (`components/elastic-pull.tsx`, `lib/utils/elastic.ts`; the
  owner, 30 Dec 2026: "I like the pull elastic feel. If it costs too much
  resource then we will skip it"). Pulled or thrown past its end a page
  stretches, about 4% at most, held at the bar's foot (the nav's top for the
  lower end), and eases back in 260ms: an installed app on Android has none on a
  scroller of its own. One `scaleY` on the scroller (`data-elastic`), from one set
  of passive listeners; no React, no layout, nothing between gestures. Measured at
  4×: about 1.5ms a frame while pulling. Where the engine bounces by itself (a
  `scrollTop` past the ends) it stands down for good; never on a sideways swipe,
  two fingers, or under reduced motion. A new page scroller takes `data-elastic`.
- **`ScrollIndicator`** (`components/ui/scroll-indicator.tsx`) — the app's own
  scroll indicator, because iOS draws its own across the scroller's whole box
  (from the screen edge, over the status bar) and CSS has no
  `scrollIndicatorInsets`. Mounted as a scroller's FIRST CHILD, but only the
  zero-height sticky MARKER lives there; the thumb itself is a
  `position: fixed` element appended to `document.body`, placed against the
  scroller's box and inset to `--chrome-top` … `--nav-bottom-offset`.
  At either end it compresses against the track instead of riding the
  rubber-band.

  **That box is measured as the thumb appears, and FOLLOWED per frame while a
  transition runs outside the scroller.** A cached copy plus a ResizeObserver
  looks sufficient and is not:
  opening the sidebar SLIDES the main panel across without changing its width
  (measured: `0..360` → `199..559`), so nothing resizes and no observer fires.
  The thumb stayed at the closed layout's right edge — 199px inside the list,
  drawing a grey rule down the middle of the flight cards, and still tracking
  the scroll, which is what made it read as a stray line rather than a
  misplaced scrollbar.

  The push is an animation now, which fires no transition event: `onSlide`
  starts and ends the following, and the thumb is followed until it has faded.

  Re-reading on scroll frames alone still leaves a visible flash, because the
  morph takes ~300ms during which there is no scroll at all — so `follow()` is
  a rAF that tracks the box while a `transitionrun` OUTSIDE the scroller is
  unfinished (the push is a transition on the sidebar BESIDE the panel, not on
  an ancestor of it) and the thumb is up. It used to follow for the thumb's
  whole visible window, which put a rect read in a rAF on every frame of every
  fling, while the list was mounting rows: 103ms of `getBoundingClientRect` in
  four flings at 4×, 24ms now. Measured across the morph, sampled every 45ms:
  the thumb is at the scroller's right edge in every frame.
- **`MODAL_SCRIM`** — `bg-black/15 dark:bg-black/50`. A flat `bg-black/50` is
  invisible over a dark app and turns the light theme (white panels, glass
  sidebar) into grey mush. Used by every dialog overlay, the nav sidebar
  backdrop and the date/time pickers.
- **`RadialBlurBackdrop`** — heaviest around the dialog, clearing toward the
  screen edges.

On a raised surface (the sidebar) a painted scrim would flatten
the material — mask the content out instead.

### Destructive Actions: No Confirmation, but Recoverable

Deleting is **one tap**. There is no dialog, no press-and-hold, and no armed
countdown — the undo is `Recently Deleted`, which holds the row for 30 days.

That is a better trade than the countdown it replaced. A timed arm charged you
ten seconds every time you deleted something on purpose, and gave you nothing
at all once the ten seconds were up; a holding area costs nothing on the way
out and is still there tomorrow.

**A locked flight opens its context preview on tap**, not nothing. It cannot be
edited, but a dead tap gave no feedback and no way to READ the entry short of
unlocking it; the preview shows the full detail and carries Unlock in its
action row.

**Every delete says so, with an Undo** (`lib/utils/undo-toast.ts`, rendered by
`UndoToastHost` in the app layout). A row that simply vanished gave no sign the
tap had landed or where the thing went, and a holding area nobody knows about
is not much of an undo. For `UNDO_TOAST_MS` (5s) "TR600 deleted · Undo" sits
above the bottom nav; Undo runs the same `restore*` Recently Deleted uses, plus
the page's own refresh. It is NOT a confirmation — the delete has already
happened — so it does not reopen the countdown question. A new delete path
calls `showUndoToast` after the soft delete succeeds.

The toast behaves like a Material snackbar (design audit, Dec 2026): its timer
is HELD while a finger is on it and while the app is in the background
(`holdUndoToast` / `releaseUndoToast`, counted), it gets at least 1.5s more
once let go, a sideways swipe sends it away, and an Undo that FAILS replaces it
with "Couldn't restore. It's still in the Bin." — it used to close as if the
flight were back.

**"Sign out of all devices"** (`app/(app)/account/page.tsx`) is not a delete:
nothing is recoverable afterwards — the only undo is signing back in on each
device. It asks ONCE, through `appConfirm` (destructive, so it starts on
Cancel, which is the bold answer), saying every device will need to sign in
again (design audit, the owner's call, Dec 2026: "Both cuts"). It was the last
user of a 10-second countdown confirm (`CountdownConfirmButton`,
`useCountdownConfirm`, `HoldProgressBorder`, `SwipeableCard`'s
`holdToConfirm` and the `pending-actions` registry), the one place in the app
that asked you to wait out a timer; all of that is gone. Do not bring a timed
confirm back.

### Camera OCR (`lib/ocr/oooi-extractor.ts`)

Two screenshot layouts are understood, plus a plain-text fallback. All three
run and the **best-scoring read wins** — a crop can look like either layout, and
`validateTimes` (OUT < OFF < ON < IN, plausible taxi/flight durations, computed
vs reported block) scores a nonsense parse near zero.

| Source | Shape | Extractor |
|---|---|---|
| Airbus MCDU AOC VOYAGE RPT | two columns, each alternating label / value | `extractFromColumns`, `extractFromLayout` |
| EFB flight-record **Time Summary** | one labelled row per event, PLANNED and ACTUAL columns | `extractFromTimeSummary` |

Time Summary maps Off Block / Takeoff / Landing / On Block → OUT / OFF / ON /
IN from the ACTUAL column, plus the planned times and the `3h50m` durations.
Two traps it handles explicitly: the yellow **delta** (`+00:05`) sits right
next to each value and parses as a perfectly good time (tokens starting `+`/`-`
are excluded), and the actual cell carries a **date** (`27 Jul 01:25`) that may
arrive as one OCR box or three.

**A read is never silent** (Muse audit, Dec 2026). A photo with no OUT / OFF /
ON / IN in it keeps the dialog open on "Couldn't read times from this photo"
and the two layouts it knows (`NO_TIMES_READ` in `image-import-button.tsx`) —
it used to close with nothing filled. A read that found times fills the form
and says so: a toast "4 times read from the photo" with Undo (the fields put
back as they were), and the times the read was UNSURE of (`unsureTimes`: in a
check `validateTimes` failed) say "From photo · check" under their label until
the pilot changes them.

**The photo is the front door** (the re-audit, 22 Dec 2026: "one photo at
the end of the flight, no keying" was a camera icon in the form's header).
ONE reader per form (`usePhotoReader`, `components/photo-reader.tsx`: the
progress dialog, the messages, a `tap` haptic when the times land) and every
way in calls its `read(file)`:

| Way in | Where | What it does |
|---|---|---|
| Read Times from Photo | `PhotoTimesRow`, right above Out | one tap to the camera, the library beside it, and **Confirm** at its end while tracked times wait (`tracked-times.ts`). Shown on a flight (not a simulator) that has begun, or is within the hour, within `PHOTO_ROW_DAYS` (14) of it and not signed or locked — a rule of the clock and the record, NEVER of the times on it: it came and went with them, so clearing Out slid it into Out's place and the lift of that swipe could land on the library (the owner, 22 Dec 2026). Always 64px, Confirm or not. A positioning sector gets it, Confirm alone, only while tracked times wait |
| the header's camera | `ImageImportButton` | Take Photo / Choose Photo, as before |
| Log, on the Flight Deck's flight card | `widgetContent` "flight", `PhotoAction` in `widget.tsx` | the capsule IS the camera (a label for a capture input); the photo goes with the flight as it opens |
| Capture Times (Android shortcut) | `/logbook?capture=1` | opens the sector just flown with its photo row lit (a new flight when none) |
| a photo SHARED into the app (Android) | manifest `share_target` → `POST /share-photo` → `receiveSharedPhoto` in sw.js → `/logbook?capture=shared` | the worker keeps the photo (`oooi-share`, one entry), the logbook opens the sector just flown and reads it |

- **Nothing is written before the pilot checks it** (the owner, 22 Dec 2026:
  "the photo will be shown along with where and what was OCRed … a clean
  structure of the out, off, on, in as a feedback for confirmation"): a read
  opens `PhotoReviewDialog` (`components/photo-review.tsx`) — the photo, each
  time OUTLINED where it was read (`locateReadTimes`: the token that holds
  it, below its own label on the MCDU, the ACTUAL column on the time summary;
  pinned on the seven real MCDU photos), and Out / Off / On / In editable
  beside it, a time the read was unsure of, or an hour from the tracked one,
  said on its row. Only **Use Times** writes them (and stamps the tracking
  confirmed); a time changed there drops the screen's own block and flight
  time so the form works them out. Inputs are 17px — under 16 an iPhone zooms.
- **The schedule is the company's** (`photoSchedule`, 26 Dec 2026): a photo's
  PLANNED column fills a blank and nothing else. Its planned on-block is worked
  out from the plan's trip time, no published arrival, and it had replaced four
  of them unsaid (TR124's 1505 became 1446). The extractors read times alone.
- **Which flight** a photo from outside is for: `flightToComplete`
  (`lib/utils/flight-to-complete.ts`) — the latest sector that has LANDED
  (its IN logged or held from tracking, else due in by its schedule, and never
  before the sector ahead of it was on blocks) and still lacks a time the
  PILOT logged; none landed, the latest begun; within 36 hours; a flight only,
  not signed or locked. It took the latest BEGUN, off flights with the tracked
  times laid in (`provisional`), so on a late turnaround the outbound read as
  complete and its photo went onto the RETURN leg, which then moved to the
  next day (the owner, 22 and 23 Dec 2026: TR308's on TR309, TR124's on
  TR125).
- **Every photo is checked against the flight it is about to go into**
  (`photoFlight`, `lib/utils/photo-flight.ts`, tested on both days): the
  photo's own PLANNED times, else tracking's, else the schedule. The check
  names the flight and its day; a photo of ANOTHER flight says "These look
  like TR124's times, not TR125's" and leads with **Open TR124** (the read is
  handed over, `ReadPhoto`, and checked again there), **Use Here** writing the
  times but not that photo's schedule; an OUT that moves the flight's day says
  "Moves the flight to …". Undo puts the date back with the times.
- **The ask crosses a navigation** as module state (`lib/ocr/photo-intent.ts`,
  `askPhotoFor` / `takePhotoIntent`), dropped after two minutes untaken. The
  form takes it for the flight it shows: a file is read at once; none lights
  the photo row and brings it into view — the camera opens only inside a tap
  on iOS, so that tap stays the pilot's.
- `usePhotoInputs` (`components/photo-inputs.tsx`) is the two hidden inputs
  (camera with `capture`, library without) — light, so the deck imports it
  without the reader. Import `warmOCR` from `@/lib/ocr/ocr-service`, not the
  barrel, outside the form.
- `/share-photo` also exists as a route (`app/share-photo/route.ts`) for a
  share that reaches the server before a worker controls the app: it opens
  the logbook. A changed manifest reaches an installed app when Chrome next
  checks it (about daily).

The flight number is deliberately NOT read from the Time Summary header — it is
the ICAO callsign (`TGW216`) where the logbook uses IATA (`TR216`).

**The MCDU report is read PER COLUMN** (`extractFromColumns`). Each label finds
its value on its OWN side of the screen, below it and above that side's next
label. Reading it as rows — a label row, then the row under it — only works
while every slot is filled, and a blank (`----`) is not read at all, so the two
columns drift out of step: on a real photo the left door time and the right
TAXI label came back as one line and IN was lost; with OUT and IN blank, a lone
FLIGHT value had no row partner. A box can hold more than one token
(`1232 0942` — the old library joined boxes, and detection can still merge
two close values), so a token's x is estimated from its character position
within the line's box. The row reader stays as a candidate; the best score still wins.

#### The engine is OURS (`lib/ocr/engine/`)

The same two PP-OCRv4 models the `@gutenye` packages ship, with their numerics
(BGR, value/255, the 0.03 detection threshold, CTC greedy decode, reads below
0.5 mean confidence dropped) — but not their plumbing. `core.ts` is written
once for both runtimes; `node.ts` (onnxruntime-node + sharp) and `browser.ts`
(onnxruntime-web + the browser's own image decoder) only supply the sessions
and the pixels.

- **The keypad is DETECTED but never READ.** Recognition is the expensive half
  and scales with the number of boxes, and on an MCDU photo about half of them
  are keys. Boxes are recognised top to bottom and reading stops at the
  screen's last line (`MCDU_STOP`: `<AOC MENU` / `RETURN TO` / `SEND*` /
  `PRINT*`) — measured, 20–24 of 37–70 boxes. That is the "crop to the screen"
  without guessing where the screen is: a photo with no such line (a cropped
  shot, the EFB Time Summary) is simply read in full.
- **Detection runs at 800** (`DEFAULT_DET_SIDE`) while the boxes are cut from
  the full 1024 image, so recognition loses no detail. All seven photos read
  identically at 640, 800 and 1024.
- **Recognition is BATCHED** (`DEFAULT_BATCH` 4 — measured best; 8+ pads every
  line to the widest and gets slower). A batch may read past the stop line;
  those reads are dropped.
- **No OpenCV.** The library cut boxes out with opencv.js — 10MB the phone
  parsed before its first photo — for what, on level text, is a flood fill
  over a typed array (`boxesFromProbabilityMap`).
- **Lines come back one per box, in reading order, NOT joined into rows** —
  the extractors group rows themselves.
- **Both runtimes are PRIMED on warm-up** (`primeServerModels` /
  `primeBrowserModels`): a session's first run allocates its buffers and starts
  its threads, which was most of a second of the first photo's time. Priming at
  the real input shapes was measured and buys nothing over the small blanks.
- **Int8 models were tried and rejected.** Dynamic quantization (after folding
  the graph's `Constant` weights into initializers so the quantizer can see
  them) made recognition SLOWER in onnxruntime-web (734 vs 446ms) and read 0/7
  photos correctly; the int8 detector was slower too. The fp32 models stay.
- **A blank slot's dashes are dropped before the extractors see them**
  (`dropDashReads`). On the device engine, reading the ORIGINAL 12MP photo,
  photo 3's empty IN (`----`) came back as "1000" — at 0.64 confidence, in a
  box under half the median line height. Every real time across all seven
  photos and every engine reads at 0.88+ and ~0.6+ of the median height, so a
  digit-bearing read below 0.75 confidence or 0.55 of the median is a dash.

#### The DEVICE reads first, the server is the backstop (`lib/ocr/ocr-service.ts`)

The server path was ~10s on a Pixel 10 in Singapore: resize and re-encode on
the phone, an upload, a function in US-East (`iad1`) that may be cold, a
MongoDB session lookup, the download. The device engine has none of that and
reads the same photo in ~1.5s once warm (4-core desktop Chromium; ~3.4s with
the CPU throttled 3×). So:

| | |
|---|---|
| camera button pressed | `warmOCR` loads and primes the DEVICE models (not the server) |
| photo arrives | `readOnDevice` |
| device not done after `HEDGE_MS` (4s) | the server is asked too; the first answer wins |
| device throws | the server is asked at once, and `deviceFailed` sends every later photo server-first (iOS before 16.4 has no WASM SIMD) |
| offline | the device's answer, or its error |

`ocr-routing.test.ts` pins that order.

- **The engine runs in a WORKER** (`engine/ocr.worker.ts`, driven by
  `engine/device.ts`), so the page's main thread is not one of ONNX Runtime's
  compute threads and stays free for the UI. A worker that will not start or
  dies falls back to the same engine on the page. `warmBrowserOCR` (idle, 3s
  after boot, online) starts the worker, which fetches its own chunk and ONNX
  Runtime's JavaScript so the service worker holds them for an offline photo.
- **Threads = min(4, cores − 1)**, leaving a core for the UI. On a 4-core host
  four engine threads against the page's rendering ran recognition ~3× slower
  than the idle benchmark.
- **Nothing on the page animates while a photo is read.** The glass's ambient
  drift used to be paused for it (`html[data-busy]`); the drift is now gone
  altogether (see "Smoothness" below), so there is nothing to hold. The import
  button's spinner went for the same reason: the processing dialog covers it.

#### Speed — where the time went, and the rules that keep it fast

Measured on the seven real photos (`lib/ocr/__tests__/fixtures/mcdu/`):

| | Was | Is |
|---|---|---|
| Server OCR in production | **never ran**: file tracing dropped `@gutenye/ocr-node`, so every photo was uploaded, refused, then read in the browser from cold | runs |
| Server, 12MP photo | 19.4s (detection at 3072×4080) | ~0.43s (1024 image, detection at 800, keypad skipped; 4 cores) |
| Upload | the photo at 2048px, 0.5–2MB | 150–220KB |
| Browser engine runtime | 24MB JSEP build + 10MB opencv.js | 11.9MB WASM-only, no OpenCV |
| Browser threads | 1 | up to 4 (cross-origin isolated) |
| Browser, photo → form filled, cold / camera-menu warmed (4-core desktop Chromium) | 11.1s / 6.6s | 2.5–5.1s / ~1.5s (3× CPU throttle: ~3.4s warm) |
| Online on a phone | the server path, ~10s on a Pixel 10 | the device path, as above |
| After the read | a fixed 600ms pause | straight into the form |

- **Detection runs at whatever resolution it is handed.** `OCR_MAX_SIDE`
  (1024) caps it on the client AND again in the route (an old client still
  sends 2048).
- **Resize on PIXELS, not bytes.** `compressImage` skipped anything under 1MB,
  and a 12MP JPEG can be.
- **Only the UPLOAD is re-encoded.** The service compresses inside
  `processWithServerOCR`; the browser engine decodes the original straight to
  `OCR_MAX_SIDE` (`createImageBitmap` + one canvas draw), with no JPEG
  round trip in between.
- **The engine is woken when the camera button is PRESSED** (`warmOCR`, on pointerdown — the OS photo sheet follows): the device
  models load and run once while the pilot is still taking the photo. Only once
  the device has failed is the server's health check called instead, which
  boots the function and primes its models.
- **A failed server is skipped for five minutes** — each attempt costs an upload
  and a round trip before the fallback even starts. A 401 does not count. The
  server request carries a 20s timeout over the BODY as well.
- **The browser runtime is at STABLE URLs**, `/models/ort-wasm-simd-threaded.{wasm,mjs}`,
  copied from the installed `onnxruntime-web` by `scripts/copy-ort-wasm.mjs` on
  every `pnpm dev`/`pnpm build` (not committed — they must match the JS loading
  them) and cached by the service worker beside the models (fetched by the
  signed-in app, never by the worker's install — see PWA Details). The `.mjs` is
  the Emscripten glue AND the script every engine thread starts from, which is
  why the alias is the NON-bundled `ort.wasm.min.mjs`: the bundle inlines the
  glue and starts its threads from its own webpack-hashed URL, which nothing
  can precache, so a threaded engine could not have started offline.
- **Multi-threaded in the browser** (`ocrThreadCount`: up to 4, one core left for the UI). WASM threads
  need SharedArrayBuffer, which needs `crossOriginIsolated`, which needs
  `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy:
  require-corp` on every response (`next.config.mjs` `headers()`). Everything
  the app loads is same-origin — Inter included, since Dec 2026 (it was a
  Google Fonts stylesheet fetched in CORS mode). `credentialless`
  would be laxer but Safari lacks it. A page served from a cache predating the
  headers simply runs single-threaded.
- **The server uses every core** (`intraOpNumThreads: availableParallelism()`).

### Component Architecture

- Root layout is server-rendered; app content uses `"use client"`
- Context providers: Auth, Sync, Theme (root level), ScrollNavbar (app level)
- `KeepAlivePages` wraps page content in `app/(app)/layout.tsx`, keeping heavy list pages mounted across navigations (see below)
- Desktop uses split-panel layout (sidebar + detail panel, one CSS grid: `components/split-panels.tsx`)
- Mobile uses bottom navbar with swipeable interactions
- Responsive switching via `useIsDesktop()` hook

### Swipe-to-Reveal Rows (`components/swipeable-card.tsx`)

`SwipeableCard` is the single reusable swipe-to-reveal primitive used app-wide
(flight/crew/aircraft lists, the flight form's field rows, and the crew/aircraft
detail rows). Built on **framer-motion** (motion values → no per-frame React
re-renders).

- **Armed on first contact.** An unarmed row has no drag feature, no
  `dragControls` and no action panel — a row is mostly read, and the flight
  form's ~50 of them mounting all that on the tap that opened it was ~800ms at
  a 4× throttle. The first pointerdown (or focus) arms it and is handed to
  `dragControls.start` in a layout effect, so that same touch swipes. The
  content's `x` motion value is bound only while armed (`UNARMED_STYLE`): a
  bound value is a framer frame-loop render for every row as it mounts, and a
  fling mounts a dozen a frame (up to 47ms of a frame at 4×, gone).
- **Gesture:** `drag="x"` with `dragDirectionLock` + `touchAction: "pan-y"` — a
  vertical gesture scrolls the list natively and never fights the horizontal
  swipe. Release settles open on the panel curve (`SPRING`, a 240ms tween) and
  shut on the 180ms exit (`EXIT`); a fast flick opens via velocity.
- **Actions** (`SwipeAction[]`): `onClick` receives the BUTTON's own box, for
  an action that anchors something to it, and the panel closes after every
  tap (`keepOpen` went with the flight card's `…` cascade, Dec 2026). Every
  action FIRES ON THE LIFT (`fireOnPointerUp`, on by default; `false` opts
  out), not on the click: straight after a swipe the click is lost on device,
  so Delete took two taps where an action on the lift took one. The lift
  counts only for a press that STARTED on that button (and that press's own
  click is swallowed: the row gone, it landed on what had moved up under the
  finger, and clearing an approach added one) — a swipe released
  over Delete never deletes — and a keyboard click (`detail === 0`) still
  fires. Rendered
  as **separate CAPSULES on the action surface** (`.control-surface`; a
  destructive one red) that
  **scale/pop in** read straight off the drag (staggered, trailing first — no
  spring of their own) and fill the row height.
  Buttons rest at `opacity 0` when closed so nothing peeks at the edge. The
  trailing button sits **flush** with the card's right edge; the left gap comes
  from `openWidth` via `justify-end` (the panel has no padding, so it collapses
  to true 0 width when closed). `icon` is optional (label-only actions like
  "Clear" are allowed). Destructive **delete/logout** actions are **icon-only**
  app-wide — omit `label` and set `ariaLabel` for accessibility (don't reintroduce
  visible "Delete"/"Revoke" text).
- **Variants:** `variant="card"` (default — standalone rounded card) and
  `variant="row"` (inline divider row inside a grouped `FormSection`). A
  swiped `row` **morphs** into a rounded, lifted card (`bg-secondary`).
- **Dividers** (`separated` prop): inset `.row-divider` pseudo-element (see
  `globals.css`) aligned to the row's `px-4` text, **not** full width. On morph,
  the dividers directly above and below the swiped row fade out via
  `[data-swipe-active]` + `:has(+ …)` rules. The pseudo-element uses `z-index:2`
  so it shows above the `z-[1]` swipeable content (otherwise wrapped/editable
  rows would hide it).
- **Tap vs drag:** a capture-phase guard swallows the click synthesised at the
  end of a drag and closes an open row instead of navigating. On a clean tap with
  no `onClick`, the card focuses a blended inline `input`/`textarea` inside it
  (those inputs are `pointer-events:none` via the `[data-swipe-row] input` rule,
  so a swipe can start over them) with the caret at the END — and once focused
  the field takes pointers again (`:focus`), so a tap moves the caret and a
  hold selects. `focus()` left a textarea's caret at the start, where nothing
  could move it, so remarks could not be deleted (the owner's report).
- **Leading actions** (`leadingActions`): revealed by a swipe RIGHT, out of
  the row's left edge — the flight card's Briefing. Same buttons and rules;
  the drag's right constraint is their width.
- **Multi-card:** opening/tapping one card closes others via the
  `swipe-card-close-others` window event — and a row already shut IGNORES it
  (every row hears it on every swipe start and tap; each used to spring to 0
  and set two states, a screen of re-renders on a swipe's first frame).
- **A press anywhere outside the open row closes it** (`openRow`, one document
  listener; the owner, Nov 2026): the header, the calendar, the page. A press
  on ANOTHER swipeable row (`[data-swipe-card]`) only closes — its click is
  swallowed, so the first tap closes and the second opens, as a native list
  does. While a menu is up (`menu-lock` — the context preview) it owns the taps.
  A TAP on the open row's own content closes it on the LIFT (within
  `TAP_SLOP_PX`), and its click is swallowed — the click straight after a
  swipe is lost on device, so it took two taps on the row itself (the owner's
  report). It is decided at the DOCUMENT, in the same capture listeners as a
  press outside (`selfPress`, then the lift), never by the row's own pointer
  handlers: those still missed the first tap on an iPhone.
- **A tap that drifted is still a tap.** Framer starts a drag at ~3px, so a
  tap on the open row with a few pixels of drift ran `handleDragEnd` AFTER
  the document's lift had closed it, read the row as open and settled it
  open again — "sometimes one tap, sometimes two" on the owner's Pixel. A
  drag that ends within `TAP_SLOP_PX` closes the row.
- **No full-swipe:** there is intentionally **no** "swipe past N% to auto-trigger
  the primary action" behaviour — it was removed. Actions fire only on button tap.

### Motion Primitives & Navigation Animation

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
- **Nav highlight** (`GravityIndicator` in `components/nav-pill.tsx`) — the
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
- **Sidebar list** (`SidebarNav` in `components/nav-pill.tsx`) — the toggle +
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
- **Hold and slide on the bar** (`PillBarContent` in `components/nav-pill.tsx`;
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

### The Action Surface — one look for everything you press

**A thing you press is a CAPSULE (or circle) on the control surface; a thing
you read is a rounded RECTANGLE on the card surface.** It used to depend on
where you were: glass capsules in the header, `bg-secondary` rounded squares
in the swipe panel, the (since removed) `…` cascade and the context preview, bordered
`rounded-md` boxes for `Button`, accent-coloured LIST ROWS for panel actions.
In the context preview the action row was the same flat slab as the flight
card above it, so the owner could not tell the actions from the card.

| Where | Is |
|---|---|
| the header's controls | flat `HeaderControl`s on `--chrome-control`, JOINED in a row (`header-controls.tsx`, below) — no glass, no shadow |
| the nav bar / sidebar, the calendar panel, the login card | a raised `Surface` (`--on-surface`, `--surface-shadow`) — no glass (Dec 2026). In the light the shadow is the Claude app's TEXT BAR, measured (Dec 2026): a white face, a ¾px hairline (#dcdcdc on white), and a soft shadow reaching ~9px below and ~3px to the sides. `.control-surface-float` takes the same |
| everything else you press — swipe actions, the preview's actions, `Button` (`outline` / `secondary`), panel actions (`ActionRow`), error and notice buttons | `.control-surface` — a FLAT capsule on `--control`, the palette's third layer: no rim, no shadow, no `backdrop-filter` |
| the primary act among several (Restore, Reload) | `.control-surface-primary` — the selected-thing fill |
| delete / sign out | `.control-surface-destructive` |

- **THREE LAYERS, told apart by TONE (Nov 2026):** the ground
  (`--background`), the CARD on it (`--card`), and the CONTROL on the card
  (`--control`) — each a generated step from the one under it, in every
  palette (`palette.test.ts` pins card/ground ≥ 0.03 and control/card ≥ 0.06
  in oklch L). They measured 1.05:1 card-on-ground and 1.01:1 button-on-card
  in the light theme — white on white — so a masked conic rim and a drop
  shadow on every button and card were all that told them apart: the noise the
  owner asked to cut. Light is the Claude app's, measured (Dec 2026): a band
  #f0eeec (L 0.951) over a sheet #f9f9f6 (0.982), white cards on the sheet
  told apart by their hairline (the test asks card/ground ≥ 0.015 in the
  light, 0.03 in the dark), grey controls (#ededea, 0.94) on cards, and the
  header's buttons WHITE on the band (`--chrome-control` — the palette's
  fourth tone: a button on the BAND, a step lighter than it in both themes,
  #2f2f2f on #0b0b0b in the dark; the owner: "our button is darker while
  background is lighter"). In the dark a card on the BAND's colour is a tone of
  its own (`--tile`, which `.dark .page-flat` makes its `--card`, with the
  controls and raised rows stepping up from it): darker than a card on the sheet. Cards carry a hairline border and NO
  shadow; the dashboard's blocks are solid `bg-card` (they were `bg-card/70`
  with a shadow, which belonged to no layer). The rim and the glass shadow
  stay only where a surface really FLOATS: `-float`, `.menu-surface`, the
  glass chrome. Measured at 4× on the logbook: the rim and the card shadows
  cost nothing either way — this is about legibility, not paint.
- **Two placements, two modifiers.** `.control-surface-inset` — set INTO a
  surface that clips (the swipe panel: the row has to clip, its content slides
  out of it) — drops the shadow, which the row's edge cut off into a grey band
  with a straight bottom on the light theme. `.control-surface-float` — over
  LIVE content (the context preview's actions) — is the same
  flat control lifted by a hairline and the menu's shadow. It was the glass's
  translucent face; the owner (Dec 2026): "no requirement to have glass
  buttons and surface anymore". `.menu-surface` (every menu) is flat too, on
  `--popover`.
- The shadow is the glass's own (`--glass-shadow`), not a hard black one —
  and on the LIGHT theme it is a CONTACT shadow (a 0.5px ring, a 1px contact,
  `0 4px 10px -6px`), not a bloom. It was `0 8px 28px` at 10%: ~36px of grey
  past every glass surface, so the open calendar cast a band under itself and
  each header capsule and the bottom bar sat in a smudge. The negative spread
  keeps the shadow inside the footprint, so a large surface blooms no more
  than a small one. A MENU, above the page rather than on it, takes
  `--menu-shadow` (a deeper lift held in the same way; the dark theme maps it
  to `--glass-shadow`).
- The surface lives in `@layer components`, so a call site's utilities still
  win. Unlayered it beat every Tailwind class, and the login page's outline
  button over the photo silently took the opaque face.
- `Button` is a capsule in every variant, and `sm` is `h-9`. `default` IS the
  primary surface and `destructive` the red one — the default used to be a
  solid accent pill, so there were two primaries for one job (Save Signature /
  Check Legality / Install beside Restore / Reload). `ghost` and `link` carry no
  surface, for a control with its own look (the login page's buttons on the
  photo). A dialog's buttons are `outline` + default, never a ghost inside a
  `GlassContainer` — glass over a flat dialog came out a near-black disc.
- The swipe buttons' pop spring is CAPPED at scale 1: they fill the row's
  height, so its ~10% overshoot sliced their tops and bottoms off at the
  panel's clip on every reveal.
- A panel's actions are `ActionRow` capsules in an `ActionStack`, under the
  content — not rows inside a `FormSection`.
- Kept as they are, on purpose: rows of a grouped list that OPEN something
  (settings sections, a time row) — they are navigation, not actions — and
  segmented tabs.

**A press is SEEN** (1 Jan 2027). The platform's grey flash is off and a phone has
no hover, so some eighty controls changed nothing under a finger: every picker row
of Settings, most of the flight form, the aircraft, airport and crew cards, the
Flight Deck's tiles; the few that did had seven tints between them, one of them
invisible on white. One rule now, in globals.css's BASE layer (`--press-tint`: 8% of
the ink in the dark, 11% on white, where less sank into the ground's own grey):

| | |
|---|---|
| a button, link or `role="button"` with no face | nothing to write: the base rule has it |
| a row that is a `<label>`, or a plain box holding buttons of its own | `press-tint` |
| a card with a face (`bg-card`) | `press-card` (its hover too) |
| bare words, a small icon | `press-fade`: a tinted box would be a square round nothing |
| a button inside something that answers already (`HEADER_BUTTON`, the search) | `active:bg-transparent` |

A control inside a pressed row answers for itself, and the row does not (a switch
excepted: pressing its label presses it). 40ms of delay, so a scroll that starts on
a row does not flash it.

### Header controls — flat, and JOINED (`header-controls.tsx`)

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

### Unified Settings/Form Layout

Flight, crew, and aircraft detail/forms share one visual system so they look
identical:

- **TILES on a flat ground** (30 Dec 2026, the owner on the Claude app's settings:
  "reconstruct the looks like for like"), measured off that screenshot: a row is
  56px, 2px of the GROUND shows between two, groups stand 24px apart
  (`space-y-6`), a group's corners are 16px and a tile's inner ones 2px, no
  border, no divider line, 12px in from the screen's edge.

  | | |
  |---|---|
  | `FormSection` (`components/ui/form-section.tsx`) | the group (`.tile-group`), its caption OUTSIDE it, 13px in Title Case, never capitals; an `action` at the caption's end |
  | a value | INK, entered or only read (`ReadOnlyRow`, `ValueRow`); muted is a hint, or "—" for one not known, or "Select" for a choice not made (`SelectRow`). `ReadOnlyRow` is the ONE row of a fact: `sub` is what it is read against, `tone` (`near` / `over`) its state; Divert, Cancelled, the discretion form, the FDP page and Send to Sign had a copy each, bold, 46px, the red another red. One more of a list is `AddRow`, the whole row the button |
  | the row open beside its list | one tint in every list: `SELECTED_ROW` (`bg-selected`, `.on-selected`); it was 20% of the accent on a card and 10% on a row (2 Jan 2027) |
  | not available | `disabled:opacity-50`, everywhere |
  | its height | 56px and the gap, whatever is in it: a switch row is `py-3.5`, a 36px button in a row takes `-my-1.5` (1 Jan 2027: 52, 56, 60 and 68 stood in one list) |
  | a row | anything carrying `row-divider`: inside a `.tile-group` that is the 2px gap under it (a border in `--tile-gap`) with its corners; elsewhere (a list in a well, `.tile-inset`; a dialog; the brief) still the inset 1px line |
  | `MenuRow` (`settings-row.tsx`) | a destination: a 22px icon in ink, the name, and at the end what it is SET to, which gives way to the name; no chevron. Settings, Account, Import & Export |
  | the ground | `PageContainer`'s `flat` and every `DetailFormPanel`, the flight form too: the BAND's colour (`--chrome`) with no sheet, told to the shell by `useFlatGround` (`lib/layout/flat-ground.ts`, `html[data-flat-main|detail]`). Held only while the page is ON SCREEN (`usePageHiddenRef`): Aircraft, Airports and Crew stay mounted, and one visit to any gave the Flight Deck, the Logbook and the brief a flat page's inset mouth for the rest of the session (the owner, 30 Dec 2026). White tiles then stand apart in the light theme as well |
  | the mouth | what scrolls under the bar on a flat page goes through one of its own: the TILES' width and their 16px corner, no edge (`.sheet-corners` under `data-flat-*`; measured off the owner's video, 30 Dec 2026). None while the Summary's calendar hangs there (`data-calendar-over`) |
  | keep the sheet | the three surfaces a duty is flown from: the Flight Deck, the Logbook, the brief. "Not [all] pages have the 'card like' sheet": every other page is flat, Summary, FDP, Aircraft, Airports and Crew since 30 Dec 2026 |
  | a list of rows of their own | `.tile-stack` (its children), or `data-tile-row` with `data-first` / `data-last` on a virtual list's rows: 2px apart, the list's own first and last corners 16px, all others 2px, read by the card as `--tile-corner` (the logbook, Aircraft, Airports, Crew, the import review). Still ONE height a row (`ROW_GAP_PX` 2, `pt-0.5`) |
  | a card | 16px (`rounded-xl`), its edge `border-card-edge`: nothing in the dark, a hairline in the light on a sheet, nothing on a flat page. A tile's edge that MEANS something (the Flight Deck's amber and red) is then the only one drawn |
  | captions | no capitals anywhere (13px; 12px on a Flight Deck tile), but for codes, the timelines' dates and the MCDU |
  | a dialog | the same ground (`page-flat`) with tiles on it: the import's two, LogTen's, the photo check, the signing screen |
  | a button on the ground itself | `--control-face`: the header's tone there, `--control` on a tile |
- **`components/ui/settings-row.tsx`** — shared `SettingsRow` / `ToggleRow` /
  `ReadOnlyRow` (`px-4 py-4`, `row-divider`). Editable `SettingsRow`s are
  swipe-to-clear (wrapped in `SwipeableCard variant="row" separated`). Inline
  inputs are styled to **blend** like the flight form's "Flight #" field —
  `border-0 bg-transparent dark:bg-transparent shadow-none rounded-none
  md:text-base` (no box, same font size in edit mode).
- **Crew dedupe:** `hooks/use-crew-form.tsx` (`useCrewForm`) owns all crew form
  state + persistence; `components/crew-form-body.tsx` (`CrewFormBody`) is the
  shared presentational body. `components/crew-detail-panel.tsx` (desktop panel,
  glass actions) and `app/(app)/crew/[id]/page.tsx` (full page, incl. "new"
  mode) are thin chrome wrappers around them — navigation is delegated via the
  hook's `onSaved` callback.
- The flight form (`components/flight-form.tsx`) keeps its own inline row
  primitives and complex auto-save/calculation logic, but its `SwipeableRow`
  wraps the shared `SwipeableCard` and its rows use the same `.row-divider`.

### Readability and Touch Targets

**Accessibility is measured, not assumed** — axe-core over every route plus an
open flight, both themes (Nov 2026: zero violations). Run again 1 Jan 2027 over
the pages, the deck's cards, the calendar, the sidebar, the time picker and the
brief; what had slipped since:

| Was | Is |
|---|---|
| the chosen tab's label 4.39:1 in the dark, a menu's chosen row and a lit capsule with it; the segmented tabs 4.32 | `--on-surface-active-fg` a step lighter, and the segmented tabs on it |
| the quiet words of the row open beside the list 4.03:1 | `.on-selected` steps them up |
| the sidebar's headings 3.16:1, another month's days 1.8:1 though they take a tap | `--on-surface-muted` all but the muted ink; the shade alone says whose month it is (`--on-surface-faint` is gone) |
| a hint in a form ("Optional", "Required") at half strength, 2.3:1, where the flight form's was not | the flight form's rule everywhere: what is entered or chosen is INK, a hint is muted |
| a Flight Deck tile was called "Duty & FDP, more" and a tappable time "Report: show on the timeline": an `aria-label` REPLACES what is inside, so a screen reader never got the figure | named by what they show, what a tap does beside it (`TILE_HINT_ID`) |
| the divider's keyboard focus drew nothing, and its value was not said | the line in the focus colour; the separator beside its button, with its share (`.split-grip`) |
| the tab bar and the detail panel were no landmark | navigation "Tabs", region "Detail panel" |
| a flight, a duty, a currency and a binned record could not be opened from a keyboard: a tap handler on a plain box | `SwipeableCard`'s `openLabel` ("Open TR983, Thu, 31 Dec 26"): a button over the row that takes no pointer and draws only its focus |

What it took the first time:

- **The page does NOT zoom — the owner's call (Nov 2026)**, over WCAG
  1.4.4, so the PWA behaves like a native app: the viewport sets
  `maximumScale: 1` / `userScalable: false` (Chrome honours it) and
  `NativeFeel` (`components/native-feel.tsx`) cancels WebKit's
  `gesturestart`, which iOS needs because it ignores the viewport. Text
  fields stay ≥16px on a phone, `<html>` keeps `touch-action: manipulation`
  (no double-tap zoom), and the FDP timeline keeps its OWN pinch. In the same
  pass: no tap highlight, no iOS callout and no image/link drag anywhere
  (`*` in globals.css; text fields and `data-selectable` get the callout back),
  and no long-press menu on TOUCH outside a field (`NativeFeel`) — a mouse
  keeps its right-click. The cost, said to the owner: text can no longer be
  enlarged by pinching; Android's "force enable zoom" accessibility setting
  still overrides it.
- **Red text is not red fill** — `text-destructive` reads `--destructive-text`
  (4.5:1 on a card and on the red-tinted notices); `--destructive` is the fill
  under a light label. The pending badge sits on `--status-pending-fill`.
- **The accent clears 4.5:1 on a control and on a tint of itself** (the
  generator checks `--control` and an accent tint as well as the cards).
- **No button inside a button.** A row that holds its own controls (a time
  row's clocks and NOW, an hour row's USE, a crew card's star) is a plain tap
  target, and a control inside it — the UTC clock, the label, the name block —
  is the keyboard's way to the same action.
- **A modal the app draws itself takes focus IN and gives it BACK**
  (`useDialogFocus`, `hooks/use-dialog-focus.ts`) — the date and time
  wheels (onto the first wheel, which takes the arrow keys), the context
  preview and the signature pad (onto its close button, never a field: that
  would raise a phone's keyboard). They carried
  `role="dialog"`/`aria-modal` but left focus on the row behind, Tab walked
  the page underneath, and closing dropped it on `<body>`. Focus moves a
  frame after the open paints, Tab wraps inside, and focus in a layer the
  dialog opened (an option menu, portalled above it) is left to that layer.
  NOT `inert` on the page behind: toggling it restyles the keep-alive stack
  (~1,400 elements) on the frame the dialog opens.
- **Placeholder and secondary text is `text-muted-foreground`, never a
  fraction of it** — the wheels' unselected rows and the date/time rows'
  `--:--` were `/50` (2.4:1); a struck-through old value keeps the muted
  colour and dims only its line.
- **Every focusable thing shows focus** — a zero-specificity `:focus-visible`
  ring in the base layer for anything that draws none of its own.

- **Every control a thumb has to hit is at least 36px** (`h-9`). Where a row
  must keep a fixed height (the virtualised lists' favourite star, a search
  chip), grow the HIT AREA with an `after:` pseudo-element on the
  `relative` control instead of the box — the logbook depends on every card
  being one height.
- **Labels are Title Case** — a row's label, an option, a section title, a
  tab, a button: "Pilot Flying", "New Flights Start As", "Add Duty", with
  short articles and prepositions lower inside ("Add a Duty", "Nothing to
  Compare"). A question in a dialog is a sentence. Helper text
  is there only where it is NECESSARY (see "Helper words").
- **A switch's ROW is the control** (`ToggleRow` is a `<label>` for its
  switch, in Settings and the flight form alike): only the 32×18 switch took a
  tap. The switch is 24×40 with a track you can see OFF (`foreground/15`, `/25`
  dark) — at `--input` it was ΔL ≈ 0.01 on a dark card, a white knob floating
  at the row's end.
- **Settings › Display asks two questions, one row each** — Clock (24-hour
  14:30 / 1430, or 12-hour) and Durations (2:30 / 02:30). The stored fields
  split them differently (`timeFormat` holds the 12-hour clock AND padded
  durations, `clockSeparator` the colon), so the rows are derived: a 12-hour
  clock has no padded durations in that model, and Durations says so.
- **A flight selected from ELSEWHERE is brought into view in the logbook
  list** (`revealFlight`, once per selection) — a note's Open flight or a deep
  link lit a row the tablet's list had not scrolled to.
- **A picker says it is one.** The flight form's Aircraft / From / To / crew
  rows open the Aircraft, Airports and Crew pages in select mode; they looked
  exactly like the tabs, with the tab's title and no way back but the system
  gesture. In select mode the title is the question ("Choose Aircraft",
  "Choose Departure", "Choose PIC", "Choose Relief Pilot") and Back to the
  flight leads the header.
- **NOW is for a time that HAPPENS** (Report, OUT, OFF, ON, IN) — not for
  Scheduled Out / In, which are published, not stamped — **and only on a
  flight dated within a day of today** (`isWithinADayOfToday`, on the UTC
  date the flight is keyed on; ±1 covers a duty across midnight and a local
  day that is not the UTC one). Five NOW buttons stood down a flight from
  last March, each offering to stamp this minute onto it. Five NOW buttons ran
  down an empty form. An empty row keeps its two columns, and where NOW is
  offered it stands OVER THE SECOND COLUMN (the owner's choice, Nov 2026) —
  the zone caption still under it, the row's height unchanged — so the
  picker's UTC | SGT switch is how an empty row is started from home base's
  time. The two columns are one fixed width (`CLOCK_COLUMN`) with a rule
  between them: side by side at 12px a thumb meant for one landed on the
  other. The column a tap lands on LIGHTS (`data-open`, for as long as its
  picker is up), and a NOW stamp lights both columns for a moment
  (`[data-stamped]`, `clock-stamp`), so a wrong row or a wrong clock is seen
  at once.
- **The time picker says which clock it sets, in the largest type on the
  sheet.** A `SegmentedTabs` UTC | SGT under the row's own name ("Off"), the
  other clock beneath it ("= 17:00 UTC"), and the clock on the selected wheel
  row itself. Switching keeps the INSTANT (01:00 SGT becomes 17:00 UTC) and
  reports back (`onFrameChange`) so the row's lit column follows. A form with a
  clock of its own (`zone`) has the one, and no switch.
- **Every new record names itself the same way**: New Aircraft and New Airport
  are `DetailFormPanel`s like New Duty and New Currency (New Airport had a copy
  of its own until Jan 2027, and so never said what was left unsaved), and a
  helper line says something only once there is something to say ("Not found
  online…" read over an empty field).
- **A short code field is sized to its code** (`SettingsRow`'s `maxLength`):
  a text input claims ~200px, which squeezed the Airline row's helper text
  into a narrower column than every other row's.
- **A licence-record choice is readable on BOTH sides.** `OptionPair` and the
  import card's role chooser were 8–11px with the unselected side at 45%
  opacity — the value a pilot may want back was the one they could not read.
  Values are `text-xs`/`text-sm`, captions `text-[10px]`, the unselected side
  plain `text-muted-foreground`.
- **A flight-form row that opens something is a button** (`pressableRow`:
  `role="button"`, `tabIndex`, Enter/Space, an accessible name), so the form
  can be driven from a keyboard. A row with its own inner button (NOW, USE)
  stops that button's keydown from bubbling to the row.
- **A time row has the app's TWO clocks, UTC and SGT, and edits either** (31 Dec
  2026). The second column was each airport's own zone, so one form changed
  clock between Out and In, and no figure on it was the one on the card. A tap
  on the row opens the picker in the clock of Settings, on a column in that
  column's. The picker takes and returns UTC (`utcToLocal` / `localToUTC` at
  `HOME_OFFSET_HOURS`). "+1" stands on each column by its own midnight
  (`nextDay`, `nextDayHome`).
- **The form's overrides are STATE, and they follow the row.** Saves and every
  recalculation read the `manualOverrides` state, never the copy on the form
  data — so anything that changes a pin (the entry-type switch, a pin made on
  another device and pulled) must change the state. Written only to the copy,
  a simulator switched to a flight kept its 00:00 night pin, and a pulled pin
  was recomputed and sent back over on the next OUT/IN edit.
- **Remarks is an inline auto-growing textarea**, not a `prompt()` — a native
  prompt is a one-line box with no preview of what is already there.
- **A choice among a few is the app's own MENU** (`ChoicePicker` +
  `OptionMenu`, `components/ui/option-menu.tsx`) — every `SelectRow`
  (Settings, the duty and currency forms), the flight form's Pilot Role, an
  approach's type, an additional crew member's role, the signer. A native
  `<select>` laid over the row opened a different control on every device
  (the wheel on iOS, a sheet on Android, a plain list on a desktop) and like
  nothing else in the app; a Radix Select before that was a web dropdown in a
  corner. The menu hangs off its control on the menu face (`.menu-surface`),
  one 44px row per option with the chosen one LIT the way the nav lights its
  tab (the selected-thing fill in a STADIUM inset from the menu's edge,
  `rounded-full` whatever the row's height — a two-line row of the duty
  chooser kept a 22px corner and read squarer than every other highlight; the
  owner: "instead of a tick, uniformity same squircle highlight like nav
  bar"), flips upward when
  there is no room below, takes the dismissing tap on a scrim, closes on
  back/Escape (`useBackDismiss`) and applies the choice as the dismissal's
  follow-up. The trigger is the WHOLE row, and its accessible name carries the
  value ("Pilot role: P2"). A record holding a value the list lacks (LogTen's
  "VISUAL" approach) keeps it as an option rather than showing nothing.
- **A HEADER button's menu GROWS OUT OF the button** (`placeOver` +
  `MorphSurface`, `option-menu.tsx`; the owner, Nov 2026) — the + menu, the
  calendar's Duties, the camera's Take / Choose Photo and the alerts bell. The
  menu's top corner sits ON the button's (top-left for a button in the left
  half of the screen, top-right in the right half, the other way when that
  side has no room), and it opens as a CLIP that starts as exactly the
  button's shape — its box and its own corner radius, `inset(… round 22px)`
  for a 44px button (`from.clip`) — and keeps THAT radius as it widens, so the
  menu's corners are the control's corners and the button's circle IS the
  menu's first frame. The shape it starts from is the button's SURFACE
  (`controlBox`, the `[data-hc]`): its box, each of its four corners — a joined
  button is round on one side only — and its fill. The clip's bottom inset is
  `calc(100% - <button height>px)` against the menu's REAL height (an estimate
  drew a strip on the first frame when the rows carried hints), and the open
  clip is the same template (`calc(0% - 0px)`) so the two interpolate. It used to scale from the
  button's box, and a scaled radius is a different corner (the owner: "the
  squircle corner doesn't match the button"). The rows arrive a beat later,
  the shadow lives on a sibling layer (a clip would cut it) and arrives with
  the full shape. The surface is the flat menu face (`.menu-surface`), and the
  CONTROL IT GREW FROM IS HIDDEN while it is open (`from.hide`, opacity 0 —
  its surface) and restored on unmount. It carries a copy of the button's own face (`glyph` —
  the icon, or a `ChoicePicker` trigger's children in its classes) that fades
  as the rows arrive and returns as the close lands: the BUTTON becomes the
  menu. The round before painted the menu SOLID to cover the button, which the
  owner rejected ("i don't want the pop up to be solid color just to hide the
  action button"); hiding the button is what the solid face was standing in
  for. A menu too wide for either side NARROWS to
  the room on the button's side (down to 200px) rather than being clamped
  across the bar — the bell's notes on a phone. ~260ms. **A menu stays in
  its PANEL** (`regionFor`, `place` and `placeOver` alike): beside a detail
  panel, a menu from the main panel's calendar or header ran across the
  divider into the detail (the owner: "respect the confines of each
  section"); a control over neither panel has the viewport. **A LIT control
  stays lit into its menu** (`from.fill`, read off the control's computed
  background in the tap): the growing surface starts in the control's fill
  and turns into the menu's face as it widens — the Duties button, filled
  while duties show, used to become plain glass on the first frame. A ROW's picker (`SelectRow`) still hangs
  below its row — `morph` is for a control in a bar. The bell is the same
  surface now, not a Radix dropdown, and its navigation runs as the
  dismissal's follow-up.
- **The camera button offers Take Photo / Choose Photo** (`PhotoSourceMenu`,
  the app's menu face) over TWO inputs — one with `capture="environment"`, one
  without. A single input with no `capture` was meant to bring up the OS sheet
  with both, and on iOS it does, but Android 14+ answers `image/*` with its
  Photo Picker, which has no camera: the pilot could only choose a photo. Each
  row is a `<label>` for its input, so the picker opens as the tap's own
  default action — iOS opens a file input only inside the gesture, and a
  choice applied after `OptionMenu`'s history round trip is outside it.
- **No `alert()` for a form error** — an inline `role="alert"` line in the
  dialog, cleared when it closes. And no browser `confirm`/`alert` anywhere:
  a question that must be answered goes through `appConfirm` / `appAlert`
  (`lib/utils/app-alert.ts`, rendered by `AppAlertHost` in the ROOT layout so
  the login page has it too). The browser's dialogs carry the site's ADDRESS
  as their title in an installed PWA, block the page while open, and were
  asking the most consequential questions in the app (unsynced edits lost on
  sign-out, another account's data on sign-in). A destructive question starts
  focused on the safe answer.
- **A date or time in a form is the app's wheel picker** (`DateRow` / `TimeRow`, the flight form's
  `DatePicker`), never `<input type="date">` — that is the browser's control,
  boxed "mm/dd/yyyy" in the browser's locale beside lists reading "Mar 14,
  2027". The picker's years span the window around today AND the year being
  edited (`pastYears`/`futureYears`); a fixed ±5 had no row for a migrated
  2011 flight or a 2034 passport. Back, the default is a whole career (70
  years) — a pilot back-filling a paper logbook could not enter a flight from
  twenty years ago at all.
- **A flight field is named through `flightFieldLabel`** (`lib/utils/field-labels.ts`)
  wherever a pilot reads it — the resolve sheet, the comparison cards, the
  import card (hour categories ask `TIME_CATEGORIES` first). Each surface kept
  its own short list, so anything off it reached the screen as "outTime".
  The FDP page's Legality Check is `FormSection` rows (`DateRow`, `TimeRow`, Dec 2026 — it was
  the last form drawing boxed fields of its own) on the same pickers; its
  clock is the form's own, SGT or UTC.
- **Every input has a label bound to it** (`htmlFor`/`id`, `useId` where a
  component can appear twice), and the login callsign carries
  `autoComplete="username"` with auto-capitalise and autocorrect off (the
  server matches callsigns case-insensitively).
- **A flight that is not there SAYS so.** The flight form's live query returns
  `null` (not `undefined`) once it has answered "no such row", so a missing
  flight reads "Flight not found" and a binned one "This flight is in Recently
  Deleted" with a way there — instead of an empty panel forever.

### KeepAlive Navigation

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

### Feedback — reports written on the go (`/feedback`, `lib/feedback/`)

System › Feedback is where a pilot writes down a bug, a new feature or a
tweak the moment they meet it, for the work to be picked up later from
MongoDB (`feedback`). Main / detail: the list (Waiting to Send, Sent) beside
the report; + opens New Report in the detail panel — Type, Area (guessed from
the page they came from), Title, Details. With it goes what reproduces it
without asking: the page they were on BEFORE opening Feedback
(`rememberRoute`, kept by `FeedbackOutbox` in the app layout), the build
(`NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`), the user agent, the screen, installed
or not.

- **Left half written, it says so**: "Report not sent · Send" (`DetailFormPanel`'s
  `unsaved` / `onKeep`), as a form with a Save does.
- **Written offline, sent later.** A report the server cannot take now
  (offline, 5xx) waits in a per-pilot OUTBOX in localStorage and goes on the
  next `online`, app start or Feedback visit (`flushOutbox`, one at a time).
  It carries the id the device gave it, and the route inserts once per
  `{userId, id}` (`$setOnInsert`), so a resend after a lost answer is the
  same report. A 400 is dropped — it would be refused every time.
- **Sending says so with a TOAST, not a dialog** (`showToast`, the undo
  toast without its Undo), and a phone goes back to the list. A dialog
  waiting for its OK put a history entry over the report's, and Back then
  landed on an empty "Select …" pane before the list (the owner's report).
- **The line under a form's title is ONE line** (`DetailFormPanel`): an
  error, else why Save is unavailable, else the description — swapped in
  place. As its own line, "Give it a title" vanished with the first letter
  and moved every field up.
- **The outbox is per account.** A report is never sent under another
  account than the one that wrote it.
- **A report is a CONVERSATION, not a one-shot** (the owner, Nov 2026:
  "it just stays open"). `messages` holds the pilot's follow-ups, the
  replies (`from: "team"`) and every status change (`event`), oldest first;
  the panel shows the status with one line of what it means
  (`FEEDBACK_STATUS_MEANING`), the conversation, a Follow-Up field and Mark
  Done / Reopen (`PATCH /api/feedback`, `actOnFeedback` — online only). A
  follow-up on a Done or Won't Do report REOPENS it: "still broken in the next
  build" is the commonest follow-up. A follow-up carries the device's id, so a
  retried send adds it once. The list sorts by last activity and says
  "Replied" while a reply waits on the pilot (`hasUnansweredReply`).
- **Reading them, and answering.** `feedback` holds one document per report.
  `lib/feedback/stored.ts` (`itemOf`) is the one reading of a document,
  tolerant of a hand-written reply and the legacy single `response` (read as
  a team reply). To answer: `$push` a `messages` entry `{ id, from: "team",
  text, at }` and set `updatedAt` (and `status` to `planned` / `done` /
  `wontfix` with an `event` entry saying so).
- **The list is what is still being worked on.** Open (and Planned) lead;
  Done and Won't Do fold under ONE "Done · n" row. Any sent report swipes
  away — or "Remove From List" in its panel — with an Undo: PATCH `remove`
  sets `removedAt` and GET leaves it out; the document stays for whoever works
  through the collection (`restore` is the Undo). The owner: done reports
  "stay indefinitely" and bloat the list. A row says only what its section
  does not (Replied, Planned, Won't Do — never "Open" under Open).

### Settings are the USER's; only the look is the device's (`lib/settings/user-settings.ts`)

Preferences used to be one IndexedDB row per DEVICE, so signing in on a new
phone meant every setting at its default, and the logbook was read and logged
differently on each device. Now they are a synced collection, **`settings`** —
one record per user, id `"settings"` — through the same engine as everything
else. Only the theme, the palette and a custom palette stay on the device
(`DEVICE_DISPLAY_KEYS`, in the `"device"` preferences row, which signing out
does NOT clear: the next person is looking at the same screen).

| | Rule | Why |
|---|---|---|
| shape | FLAT — one field per preference (`display_timeFormat`, `autoFill_night`, `duty_minutesBeforeOut`, `logging_pfRole`, `favoriteAircraft`) | the engine merges per field; a `display` OBJECT would let one device's clock-format change send its whole group back and revert another device's |
| sparse | an unset key is `null` on the server and absent on the client, and reads as the default (`resolveSettings`) | a default written down is indistinguishable from a choice |
| writes | only keys whose value MOVED (`settingsPatch`), always as an UPDATE patch from the row's base — base 0 with no row (`writeSettings`); the server inserts it if the account has none | a new device at its defaults states nothing, so it cannot overwrite the account |
| keys | derived from each group's DEFAULT object (`GROUPS`) — add a preference to a default and it is a synced field | one place to add one |
| upgrade | `migrateLegacyPreferences` carries the old per-device row up ONCE, after a complete pull (`knownSeq`), seeding only non-default choices the account lacks, then deletes it | two upgraded devices merge instead of the second overwriting the first |

`getUserPreferences()` still returns the one familiar shape (synced settings +
the device's look); `saveUserPreferences()` splits a save between the two. The
provider reloads the synced half on `onDataChanged`, so a change on one device
reaches the others' screens, and skips that while its own save is pending.

### One way to write a day (`lib/utils/date.ts`)

Every date a pilot reads is **`Fri, 27 Nov 26`** — weekday, day, month, two-
digit year (the owner's choice, Nov 2026) — through `formatDay` (a stored
"YYYY-MM-DD"), `formatDayAt` (an instant, on the calendar of a zone, home base's
unless said) or `useStamp` (when something happened: `Fri, 27 Nov 26 0605Z`). Half
the app read "Nov 27" and half "27 Nov": the flight form, the roster, the FDP
page, the dashboard and the Bin each built their own `Intl.DateTimeFormat`, in
`en-US` or `en-GB` or the device's locale.

- Where a context makes a part redundant or there is no room, a part is
  DROPPED, never reordered: `27 Nov` on a chart axis or a caption, `Fri, 27 Nov`
  in the Legality Check (it looks days ahead), `16 Oct – 6 Nov 26` never — a range
  inside one year carries no year, across two each end carries its own
  (`formatDayRange`: `1 Nov – 30 Nov 26`, `28 Dec 26 – 3 Jan 27`).
- A short date that may be of ANY age carries its year where it is not this
  year's (`year: "other"`, `formatYMDShort`): "Last there 22 Jan", read on 30
  January 2027, was a year and a week ago.
- The parts are put together by hand, not by a locale: `en-GB` and `en-US`
  disagree on order and comma, and Node's ICU and a browser's can disagree with
  each other, which is a hydration mismatch.
- The logbook card's stacked `27 / NOV 26` and the calendar's month labels are
  the same order already and stay as they are.

**A rest's length reads the same everywhere** (`formatRestSpan`,
`duty-status.ts`): `10:42` under 100 hours, `21d 6h` from there. The dashboard
printed `510:13` where the FDP page printed `21d 6h` — and the FDP chart's own
rest label and rest detail then still wrote `200:05/12:00`; they go through it
too (with the pilot's duration format under 100 hours), and a rest that long
drops the `/minimum` it passed days ago. On the dashboard's duty band the
middle cell is captioned `Min 12:00`, not `Of 12:00` (a span beside a
requirement is not a fraction of it), and the first cell is ONE clock:
`08:05Z` over `REST FROM 2 NOV`, not over a second clock (`ENDED 07:05Z`).

**The four rolling limits have one name each**: Duty 14d, Duty 28d, Flight 28d,
Flight 12m — on the dashboard's limits band, the FDP page's tabs and the Quick
Check alike (they were "1y", "12M Flight" and "12mo Flight"). The dashboard's
figure and the FDP page's may differ by hours: the dashboard counts whole UTC
days, the timeline the continuous 24-hour windows ending at its pointer (see
"Rolling windows are whole UTC DAYS" and "The FDP page").

### Display Preferences

`DisplayPreferences` (`types/db/stores.types.ts`) drives formatting app-wide.
Two of them are easy to conflate:

- **`timeFormat`** — how a **duration** is written (`2:30` / `02:30` / 12h).
  `formatHHMMDisplay`.
- **`clockSeparator`** — how a **clock time** is punctuated: `02:30` vs `0230`.
  `formatClockDisplay`.

A duration always keeps its colon regardless of the setting, because `400`
cannot be read as four hours.

**TWO CLOCKS: UTC and HOME BASE's** (`lib/utils/home-clock.ts`, 31 Dec 2026; the
owner: "I don't need the local phone time. It will be too prone to error for
pilot, jumping different time zone … WSSS is the home base hence SGT. And UTC").
With Zulu off every page read the PHONE's zone, which is wherever it last landed.

| | |
|---|---|
| Settings › Display › Time Zone | UTC (Zulu) or Home Base (SGT); stored as `useZuluTime` still |
| `HOME_ZONE`, `HOME_CLOCK`, `HOME_OFFSET_HOURS` | the one place home is; `zoneOf(zulu)` for a formatter |
| `wall` / `fromWall` / `midnightOf` / `ymdOn` | an instant's parts, midnight and day on the pilot's clock, and back. Never `getHours()`: a test reads the source for it |
| named | Zulu has its Z. Home base's is said once a screen, on the timeline's pointer ("0610 SGT"), over a METAR's and TAF's own Zulu text, and in a form's title; the times under it are bare |
| `formatInstant`, `formatDayAt`, `dayKeyAt`, `useDayKey` | home base where no zone is given |
| a new flight's date | on SGT the Date row is the day at home, "Date (SGT)" with the UTC one under it where that differs. Its FIRST time keeps that day: 0635 on the 31st is stored 2235Z on the 30th (`dateOn`), by hand, a photo and Lookup alike (which then asks for that UTC date's flight) |
| an airport's own time | only where it is said with the airport: "0815 at ROAH", the airport's page and card, the brief's arrival |

**A stored time is SHOWN on the pilot's clock, its day with it**
(`lib/utils/shown-time.ts`, 31 Dec 2026; the owner: "Logbook is not follow
setting preferences. Tried changing to not using Zulu time, it stayed on Zulu").
The logbook card printed the stored UTC with a fixed "Z", under a calendar that
had the same flight on its local day.

| | |
|---|---|
| `shownClock(date, hhmm, display, from?)` | one stored "HH:MM" as Settings has it: Zulu or home base's, 24 or 12 hours, colon or none |
| `shownDay(row, zulu)`, `useFlightDay()` | the day a flight is ON: TR135, off blocks 1740Z on the 29th, is the 30th at 0140. Every page that names a flight's day asks it: the card, its history, crew, aircraft, Summary's list, Discrepancies, Notes, the import |
| the list | a row's `date` is the day its card shows (`buildLogbookRows(…, zulu)`), so the calendar, a tap on a day, the year rail and the search ("31 Dec") agree with what is printed |
| a duty's form | is in that clock too (`shownHours` / `storedHours`): 0600 on the 30th is edited so, and stored 2200Z on the 29th. "+1" is the day after on the clock it is read in |
| stays UTC | what is stored; what a day COUNTS toward (a period, a limit, a year's total); the exports, a flight shared as text and the signer's page, which say so; the photo check, read against a screen in UTC |
| Zulu | 24-hour with its Z whatever the 12-hour setting (`formatInstant`): "04:35 PM" has no Z and reads as local. Settings says so |

`runwayLength` (`ft` / `m`, Settings › Display › Runway Length, schema 7)
goes through `formatRunwayLength` — the airport card and the briefing's
Airports alike; the sources store feet.

`airportIdentifier` (`icao` / `iata` / `both`) goes through `useAirportCode`
(`lib/airports/airport-codes.ts`) on EVERY page — the brief, the notes, the
exports and shared text too (the owner, 25 Dec 2026: "it should follow settings
preferences throughout the PWA"):

| | |
|---|---|
| `code` | one airport, both codes where both were asked for |
| `short` | one code: a tab, a route, beside a runway |
| `route` | a stored "WSSS-WIII-WSSS" |
| `text` | a line the APP wrote earlier or in a pure function ("Cancelled TR438 WSSS–WADD", "Covers WMKJ"): its routes, and the airports it is told of |

The IATA comes off the record, else the logbook's flights, else the device's
table, read by key and shared (`iata-store.ts`: an alternate, a NOTAM's
airport). Pure functions take `codes` / `code` and write ICAO unless told. The
Airports list is ordered, and its rail lettered, by the code it shows. Left as
they are: INIT A (the MCDU takes ICAO), and words the app did not write — a
NOTAM, a METAR, the filed route, a note.

### Palettes (`lib/theme/`)

The colour is DATA, and the pilot chooses it: six presets (**Graphite** —
the default — **Horizon**, **Night Ops**, **Classic**, **Evergreen**, **Dusk**)
plus **Custom**, all in Settings › Appearance beside the light/dark/system mode.
The two are orthogonal: a palette has a light and a dark half.

**ONE generator.** A palette is a `PaletteSeed` — accent hue + vividness, the
hue the greys lean toward + how far, and how deep the dark ground is
(`dim`/`deep`/`black`). `generatePalette(seed, mode)` builds every surface and
text token from it. Presets are named seeds and Custom is a seed the pilot
edits, so none of them can come out unreadable: the generator moves the
accent's lightness until it clears 4.5:1 on every surface it lands on, keeps
muted text at 4.5:1 and body text at 7:1, and pulls out-of-gamut colours in
by CHROMA rather than letting the browser clip a channel.
`palette.test.ts` pins all of that for every preset in both modes AND for a
sweep of custom seeds across the whole hue circle at every depth.

| What a palette owns | What it does not |
|---|---|
| background, cards, `--tile` (a card on a flat page), popovers, secondary/muted/input/border, the sidebar, foregrounds, `--primary`, `--ring`, `--chart-1` | the status ramp (met/close/caution/not met mean the same in every palette), `--destructive`, the other chart series |
| | the raised surfaces: `--on-surface` / `--on-surface-active-fg` are DERIVED from `--card` / `--primary` with `color-mix`, so they follow any palette |

**The header band is a step DARKER than the sheet in both themes, and its
buttons a step LIGHTER than the band** (`--chrome`, `--chrome-control`;
`palette.test.ts` pins both, light at the Claude app's 0.951 / 0.982 /
white).

**Every dark half is night-adapted**: a header band (the status bar's
colour) at or below L 0.19, a ground (the sheet) at or below L 0.23, and text a
dimmed off-white (never `#fff`) — a large bright field is what costs a pilot
their dark adaptation. Night Ops is the extreme: a `black` ground and a red
accent.

**Offline by construction — nothing is fetched.** `applyPalette`
(`lib/theme/apply.ts`) writes the generated CSS into ONE
`<style id="oooi-palette">` and into localStorage; `PALETTE_BOOT_SCRIPT`,
inlined in the root layout's `<head>`, puts it back before the first paint on
the next launch, so a cold start shows the chosen palette rather than
flashing Graphite. localStorage holds the RESULT (CSS + the grounds' hex), so
the boot script needs no generator. The preference itself (`display.palette`,
`display.customPalette`) lives in the preferences row in IndexedDB, per
device.

- **The stylesheet wins on SPECIFICITY, not order** — `html:root` /
  `html.dark` against globals.css's `:root` / `.dark` — so it does not matter
  where the `<style>` lands.
- **globals.css carries the DEFAULT palette, generated.** The two blocks
  marked `palette:light` / `palette:dark` are Graphite exactly as the
  generator builds it, and `palette.test.ts` fails if they drift: they are what
  renders before a palette is applied, so a mismatch is a first frame in a
  different colour. Change a colour in the generator or a seed, then
  regenerate those blocks — never hand-edit them.
- **The provider applies the palette only once preferences have LOADED.**
  Before that the boot script has already painted the last palette; applying
  the in-memory default over it flashed Graphite on every launch.
- **Choosing a palette moves nothing.** The chosen card's tick rides on its
  swatch's corner; in the text column it took the words' width, wrapped the
  description and shifted the grid.
- **The custom editor previews LIVE on the whole app** — rAF-batched
  `applyPalette` while a slider moves — and commits to the preference 400ms
  after it settles. Committing per step re-rendered every consumer of the
  preferences context at slider rate.
- **The status bar follows the mode actually on screen, live.** The boot
  script creates the ONE `<meta name="theme-color">` and keeps it on the
  current mode's ground through a MutationObserver on `<html>`'s class
  (`DEFAULT_GROUND` before any palette is stored; `syncThemeColor` re-runs it
  for a new palette). Two bugs it replaces: the tag came from the layout's
  `viewport.themeColor`, and Next put that static pair (keyed to the OS's
  dark/light) back on every client navigation, so a light-theme pilot on a
  dark-mode phone got a dark bar on every page after the first; and the sync
  ran in the preferences provider's effect on `resolvedTheme`, which runs
  BEFORE next-themes' own effect sets the class, so it read the old mode and
  the bar only changed on the next launch. `public/offline.html` still
  carries Graphite's values. (An installed iOS app
  ignores theme-color: `black-translucent` draws white status-bar text over
  the page, read once at launch.)
- **A preferences row with no mode in it is NOT "dark".** The provider takes
  the mode next-themes is actually showing; holding the in-memory default meant
  the first unrelated setting saved (choosing a palette, say) wrote "dark" into
  the row and the next launch flipped a light-mode pilot to dark.

Scheduled (unflown) flights are drawn in the accent (`text-primary` on the
logbook card and the calendar bar): planned is the accent, whatever it is. The
text says it; the card carries no accent BORDER as well (the owner: a flight
still to fly does not need one). Their SECONDARY text
(month, aircraft, flight number) is `.text-primary-muted`, the accent mixed
toward `--muted-foreground` — never the accent at a fraction of its opacity,
which let the card through at 3.6:1.

### State Management

| State Type | Mechanism |
|---|---|
| Persistent user data | Dexie (IndexedDB) |
| Server cache | SWR with Dexie fetcher |
| Auth & sync status | React Context API |
| Transient UI state | React useState |
| URL-driven state | URL search params |

## Naming Conventions

| Kind | Convention | Example |
|---|---|---|
| Components | PascalCase | `FlightList`, `DutyCardBody` |
| Hooks | camelCase with `use` prefix | `useFlights`, `useDBReady` |
| Functions | camelCase | `addFlight`, `fetchFlights` |
| Types/Interfaces | PascalCase | `FlightLog`, `Aircraft` |
| Constants | SCREAMING_SNAKE_CASE | `CACHE_VERSION`, `PRECACHE_ASSETS` |
| Component files | kebab-case `.tsx` | `flight-list.tsx`, `duty-entry-card.tsx` |
| Hook files | camelCase `.ts` | `useFlights.ts`, `use-db.ts` |
| Store files | kebab-case `.store.ts` | `flights.store.ts` |
| Type files | kebab-case `.types.ts` | `flight.types.ts` |

## Import Aliases

Configured in `tsconfig.json`:

```typescript
@/*            → ./*           // General alias
@/types/*      → ./types/*     // Type definitions
@/lib/*        → ./lib/*       // Utilities & services
@/hooks/*      → ./hooks/*     // Custom hooks
@/components/* → ./components/* // React components
@/config/*     → ./config/*    // Configuration
```

Always use these aliases instead of relative paths.

## Key Patterns

### Data Hooks

Data hooks in `hooks/data/` use SWR backed by Dexie:

```typescript
// Pattern: hook reads from Dexie, mutations write to Dexie + enqueue sync
const { flights, isLoading } = useFlights();
```

**`useDBReady` is a MODULE STORE**, read through `useSyncExternalStore` — the
same shape as `useIsDesktop`, and for the same reason. It used to be a
`useState(false)` plus an effect in every consumer, so every page that reads
data rendered once as "not ready" and again as ready, *even when the database
had been open since the first page*. That first render is what put a skeleton
on screen for a frame on every mount of every list, and five of them mount at
once. With one process-wide answer a page mounting after init has it on its
FIRST render and paints its data straight away. Its snapshot object is cached
and rebuilt only on a real transition (`useSyncExternalStore` compares by
identity and will loop forever on a fresh object).

### Forms

Forms use lightweight custom hooks (`hooks/use-crew-form.tsx`, `useDraft` for a draft over a live record) rather than a form library. Validation is hand-rolled where needed. There is no React Hook Form or Zod dependency.

### API Routes

Server-side routes in `app/api/` follow Next.js App Router conventions with `route.ts` files exporting HTTP method handlers (`GET`, `POST`, `DELETE`).

Notable route groups:

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/api/lookup/<route>` | GET | Yes (session or `x-lookup-secret`) | The gateway Worker's normalized routes (`airport` — the timezone as the source gave it, blank on its position-only tiers), EDGE (`lib/lookup/client.ts`; Node code: `lookupFromEdge`) |
| `/api/lookup/aircraft/candidates?q=` | GET | Yes | Every aircraft the text could be, each marked `exact` — the Worker's `/search`, then `aircraft/flights` for a whole registration search did not list; `exact=1` for that registration or 404 |
| `/api/lookup/airport/candidates?q=` | GET | Yes | Every airport a partial code (or a name) could be — the Worker's `/search` |
| `/api/lookup/flight/suggest?number=&date=` | GET | Yes | A flight number on a UTC date: that day's schedule (`basis: "scheduled"`) or its usual times (`"usual"`); `out=HH:MM` picks between two the same day |
| `/api/lookup/flight/times?number=&date=&out=[&dep=&tz=&icao=]` | GET | Yes | That flight's OUT / OFF / ON / IN, status and aeroplane — recorded (the flight-status page, about three days back), else tracked OFF / ON with estimated OUT / IN (the flight-tracking page, about twelve) |
| `/api/lookup/flight/gates?number=&date=` | GET | Yes | That flight's gates, terminals and belt — the tracked flight, else the airport boards; "" until published |
| `/api/lookup/airline/{fleet,timetable}`, `/api/lookup/airport/delays` | GET | Yes | An airline's fleet by type; its flights from one airport to another with when each leaves; how late an airport is running |
| `/api/lookup-test/<route>` | GET | No (OFF in production unless `LOOKUP_TEST_ROUTE=1`; a preview is behind Vercel's deployment protection) | The operator's test door, EDGE: every `/api/lookup` route without the sign-in, plus the Worker's `/probe` (`probe?explore=1`) run from where the APP runs — never `/raw` |
| `/api/lookup/weather?ids=` | GET | Yes | METAR and TAF for up to 24 stations from the weather cache (MongoDB snapshot, refreshed on demand from aviationweather.gov's cache files) — Node |
| `/api/lookup/runways?ids=` | GET | Yes | Which runways up to 24 airports have, their lengths, thresholds, true headings, elevations — settled from the live source and OurAirports, one MongoDB document each; refreshes a week-old store after answering — Node |
| `/api/reference/runways` | GET | CRON_SECRET | The weekly refresh of the runway geometry: a conditional GET of OurAirports' file, only changed airports rewritten (`?force=1` reads it regardless) |
| `/api/lookup/alternates?path=&dests=&exclude=` | GET | Yes | The TAF aerodromes near each destination and along each leg, with their METAR / TAF from the weather snapshot — Node |
| `/api/lookup/pool/aircraft` | POST | No | The shared aircraft pool — enriched submissions, MongoDB (Node) |
| `/api/lookup/pool/airport` | POST | No | The shared airport pool — enriched submissions, MongoDB (Node) |
| `/api/submissions/aircraft` | POST | Yes | Submit custom aircraft for enrichment |
| `/api/submissions/airport` | POST | Yes | Submit custom airport for enrichment |
| `/api/enrichment/batch` | POST | CRON_SECRET (required) | Background enrichment of pending submissions; fails closed if `CRON_SECRET` is unset |
| `/api/timezone?lat=&lng=` | GET | No | Coordinate → IANA timezone via geo-tz |
| `/api/account/step-up` | GET | Yes | Issue a user-bound single-use WebAuthn challenge for step-up |
| `/api/account/totp/reveal` | POST | Yes (passkey step-up) | Reveal the TOTP seed + otpauth URI to re-add an authenticator |
| `/api/account/callsign` | PUT | Yes (passkey step-up **or** TOTP) | Change callsign |
| `/api/account/sessions` | GET/DELETE | Yes | List sessions (with device `userAgent`); revoke one (incl. current) or all |
| `/api/signatures` | GET/POST/DELETE | Yes | The pilot's links out for signature: make one (its secret is answered ONCE), list them, take one back, settle a flight left unsigned or decline its changes |
| `/api/alerts` | GET/POST/DELETE | Yes | This device's notifications: the key to register with, its push address (or a test sent to it), off |
| `/api/alerts/run` | POST | `x-lookup-secret` | One round of the notifications' clock, from the gateway Worker every five minutes |
| `/api/sign` | POST | The link's secret + staff number, in the body | The signer's end: open a link, sign its flights, with changes or without, or leave one unsigned. No account, no cookie read |
| `/api/feedback` | GET/POST/PATCH | Yes | In-app feedback: POST files a report (idempotent on the device's id), GET lists the pilot's own, PATCH adds a follow-up or marks done / reopens |

### Console Logging

Debug logs use prefixed format: `[App]`, `[Auth]`, `[SW]`, `[UserDB]`, `[Sync]`, etc.

## Configuration Notes

- **Webpack** is used explicitly (`--webpack` flag), not Turbopack
- **A type error FAILS the build** (since Jan 2027; it was ignored): about 20 s of the build, 3.5 GB at its most, under the 8 a deploy has
- **Nothing in the ROOT layout imports from `@/lib/db`** (or `@/hooks/data`): that file re-exports every store, and the stores bring the briefing reader, the FDP rules and the flight checks. The sign-in page and a signer's page were downloading them, 47 KB compressed of 281. `lib/db/init.ts` opens and clears the databases; import the one store you read
- **No dependency is pinned to `latest`**: any `pnpm add` would have moved swr, next-themes and two Radix packages unasked
- **Lint never runs in the build** — Next 16 dropped the `eslint` key and the build step with it; it runs on every pull request (`lint:ci`), never in a deploy
- **Next 16.5.3** (27 Dec 2026, from 16.0.10: 103 known holes in the packages down to 19: a zip reader only an install script uses, an XML reader of a cloud sign-in never loaded, and the MongoDB driver, where a forged DNS answer could redirect a `mongodb+srv` connection until driver 7.8). `next dev` would write an `AGENTS.md` into the project: `agentRules` and `experimental.agentUpgrade` are off. The build says the EDGE runtime is deprecated: the lookup door stays on it, because the live flight source challenges calls made from Node (see the gateway)
- **A package that opens a file beside its own code is EXTERNAL, and the file named in `outputFileTracingIncludes`** (30 Dec 2026): geo-tz, bundled, looked for its zone data in the build's folder, so `/api/timezone`, an added airport's and the nightly job's timezone were "" for every zone with a border in it, on every deploy and unsaid (the device fell back to the nearest airport's). It is `geo-tz/all`: the default set merges zones alike since 1970, and Bangkok was "Asia/Jakarta"
- **An upgrade of Next is tried on the live harness first** (`scripts/sync-live-test/`, a real MongoDB, signed in), and with the service worker both ways, old build to new and back: every page stored again, one reload in the first second and none on a tab, every page opened offline
- **8GB heap** allocated for builds due to OCR model processing
- **shadcn/ui** uses the New York style with CSS variables and RSC support
- **Tailwind CSS v4** via `@tailwindcss/postcss` PostCSS plugin
- **Dark mode** is class-based via `next-themes`
- **`console.log`/`console.debug` are stripped from production bundles**
  (`compiler.removeConsole`, keeping `error`/`warn`) — don't rely on `console.log`
  side effects, and use `console.error`/`console.warn` for anything that must
  surface in production
- **The client router never refetches a page within its life**
  (`experimental.staleTimes`: dynamic a day, static 30 days). Every page is a
  client-rendered shell whose server payload is fixed per build; a new build
  arrives by a reload. Do not lower these — at the defaults a tab switch after
  five minutes waited on the server
- **FDP pipeline results are memoized at module level** (`hooks/data/use-fdp-data.ts`
  → `computeFDPResult`): the dashboard isn't keep-alive, so its `useMemo` dies on
  every navigation — the module cache makes re-mounts a cache hit. It is keyed
  on the INPUT ARRAYS' identity (SWR keeps an array while its content is
  deep-equal, so identity is "did anything change") + the tz entries + a
  5-minute bucket. It was the row count and the LARGEST `updatedAt`, which a
  row pulled with an older clock — or any edit while some row carried a later
  stamp — left unchanged: a new flight drew no duty bar until a restart (the
  owner's report). Keep heavy computation + the cache write in that plain
  module function, not in the hook (render purity).
  **Anything "as of now" in that result is as of when it RAN**, and it runs
  again only when the data changes — so the dashboard does not read
  `restUntilLegal` from it: `usePilotStatus` calls `calculateRestUntilLegal`
  at its own minute clock. Cached, a pilot who stamped IN before the duty's
  debrief had rest counted from the duty BEFORE for the rest of the day (the
  owner's 18 Nov 26 report). A new "now" figure on the dashboard is computed
  there too, never read off the cached result. And a duty becomes the one rested FROM at its
  last ON-BLOCKS once every sector has flown (`partFlown` duties wait for the
  debrief): waiting for the debrief left the post-flight half hour reading
  "Duty complete" over 41 hours of rest from the duty before
- **Fonts**: **Inter is the single app typeface** (sans + numbers), SERVED BY
  THE APP (Muse audit, Dec 2026): Google's v21 subsets, same unicode ranges, in
  `public/fonts/inter/` (`inter-v21-*.woff2`, OFL beside them), declared by
  `@font-face` at the top of `globals.css`, the Latin face preloaded in
  `app/layout.tsx` and precached by the worker. The family is still named
  "Inter" — canvas text measurement names it (`lib/utils/text-fit.ts`), which
  is why it is not `next/font` (that renames the family). A new version is new
  file names (`/fonts/*` is cached for a year). `--font-sans` and `--font-mono` both
  point to Inter. There is intentionally **no `font-mono`** in the app — use
  `tabular-nums` (Inter has tabular figures) for aligned numbers, not a monospace
  class.

## Linting

ESLint uses a **flat config** (`eslint.config.mjs`) that spreads
`eslint-config-next/core-web-vitals` **directly** — `eslint-config-next@16`
ships native flat-config arrays, so wrapping them in `FlatCompat` double-wraps
the plugins and throws a "Converting circular structure to JSON" error. `eslint`
and `eslint-config-next` are declared devDependencies (keep `pnpm-lock.yaml` in
sync; Vercel uses frozen-lockfile). `pnpm lint` should stay **green (0 errors)**.

### The advisory react-hooks v6 warnings (34, intentionally `warn`)

Next 16 bundles **`eslint-plugin-react-hooks` v6**, which ships the **React
Compiler** rule suite (`set-state-in-effect`, `refs`, `immutability`, `purity`,
`static-components`, `incompatible-library`). This codebase predates the
compiler, so these fire on patterns that are **correct in standard React**. They
are downgraded to **warnings** in `eslint.config.mjs` on purpose — do **not**
re-promote them to errors or mass-refactor to silence them. The classic
load-bearing rules (`rules-of-hooks`, `exhaustive-deps`) keep their default
severities.

Why each is left (they are resolvable, but the fix is a real refactor with
regression risk, and several are false positives for our constraints):

- **`set-state-in-effect`** — flags SSR-hydration effects (read `localStorage`
  then `setState`, which *must* be post-mount, e.g. `use-sidebar-context`) and
  reset-on-prop-change effects. "Compliant" rewrites mean `useSyncExternalStore`
  / derived state per hook — easy to introduce hydration mismatches.
- **`refs`** — flags the deliberate `ref.current = latest` write during render
  (e.g. `use-page-actions`) used to avoid effect-dependency churn / button
  flicker. The "fix" reintroduces the flicker.
- **`incompatible-library`** — `@tanstack/react-virtual`; not fixable in our code.
- **`immutability` / `purity`** — conservative compiler analysis (e.g. the login
  TOTP auto-submit effect); not real mutations.
- **`static-components`** — a Recharts `content={<CustomTooltip/>}` defined in
  render (closes over theme); hoisting means threading every prop back through.
- **`@next/next/no-page-custom-font`** — no longer applies: Inter is the
  app's own `@font-face` (see Fonts), not a Google Fonts `<link>`.

When **genuinely** missing a stable dep (a `useCallback`/`useMemo`/router/setState
dispatcher), add it. When excluding a dep is intentional (the flight-form
re-init/auto-save effects keyed on `resolvedFlight?.id` — depending on the full
object clobbers in-progress edits on every reactive Dexie write), add an
`// eslint-disable-next-line react-hooks/exhaustive-deps` **with a rationale**.

Clearing the remaining warnings is a deliberate "adopt the React Compiler"
project, individually tested — not a piecemeal lint cleanup.

**New code, however, must not add new advisory warnings** — write it
compiler-clean and keep the baseline as a cap: `pnpm lint:ci` fails past 34, and a
change that clears some lowers the number in `package.json`.
In practice: put `setState` inside callbacks / event handlers / subscription or
timeout callbacks rather than synchronously in an effect body, derive state
instead of effect-then-setState, and avoid `useLiveQuery` in new components
(read counts via an async effect + the sync `onDataChanged` subscription, as
`components/first-sync-splash.tsx` does).

## Environment Variables

- `MONGODB_URI` — MongoDB connection string (required)

## Known Issues & Deferred Work

### FDP / roster legality — audited against the regulation (14 Aug 2026)

The source is the **Air Navigation (121 — Commercial Air Transport by Large
Aeroplanes) Regulations**: the **FIFTH SCHEDULE (Regulation 178)** for the
limits, and the **FIRST SCHEDULE (Regulation 2)** for the words those limits
are written in. Everything below was checked cell by cell against those
documents.

**`lib/utils/roster/__tests__/fdp-tables.test.ts` transcribes the schedule's
own figures**, not the implementation's — it is the check ON the tables rather
than a copy of them. `rest-period.test.ts` does the same for paragraph 3,
`regulation-definitions.test.ts` for the First Schedule and
`circadian-rest.test.ts` for paragraph 4. If a table ever needs to change,
change the test from the regulation first.

#### The FIRST SCHEDULE definitions are code, not assumptions

`lib/utils/roster/regulation-definitions.ts` holds them. They are not helper
utilities — they are the vocabulary the Fifth Schedule is written in, and every
one of them used to be an assumption scattered through the calculator. Three of
those assumptions were **wrong**, all in the permissive direction:

| Term | What the code assumed | What the schedule says |
|---|---|---|
| local night | a fixed 22:00–06:00 SGT band | an 8-hour period falling between **2200 and 0800** local |
| rest start | 30 minutes after gate-in | **one hour after the crew member is free of all duties** |
| acclimated | within 2 hours of home base | **3 consecutive local nights free of duty in a time zone** |

- **"When am I legal" is a SEARCH, not a lookup.** Para 3(1)(a)/(b) are
  conditions on the rest period AS PROVIDED, and whether it includes a local
  night grows as the crew member waits. `calculateRestUntilLegal` therefore
  takes the earlier of two ends: wait for the local night to complete and 10
  hours suffices, or don't and it is 12. Testing for a night ONCE over a
  hypothetical 10-hour rest and falling to 12 when that failed missed every
  case in between — rest starting in the evening reaches its eighth hour inside
  the 2200–0800 window around the eleventh hour of rest, and 3(1)(a) then asks
  for 10. Reported by the owner: 06:26 shown where 06:00 was legal.
  `earliestLocalNightCompletion` is the forward half of `containsLocalNight`.
- **A local night is any 8 contiguous hours inside a TEN-hour window.** Rest
  running 00:30 → 08:30 is a full local night and used to read as none, taking
  the requirement from 10 hours to 12. In the other direction, ANY overlap used
  to count, so rest that merely clipped 22:00 claimed 3(1)(a)'s 10 hours when
  3(1)(b)'s 12 applied. And it is read in **SINGAPORE time, wherever the rest
  is taken** (`LOCAL_NIGHT_ZONE_MINUTES`) — the owner's ruling, Nov 2026. It
  was the zone the previous duty arrived in, which on a layover moved the
  window by the zone difference. Acclimatisation's "3 local nights in a time
  zone" is a different question and is still read in that zone.
- **A duty period ends when the crew member is free of ALL duties.** Para 7(2)
  puts 90 minutes of checks around the flying with at least 60 before it, so at
  least 30 minutes of post-flight checks are still duty — and the rest period
  then commences an hour after THAT. The old model ended the duty at gate-in
  and let 30 minutes stand for both, over-counting rest by an hour.
- **Acclimatisation is a STATE built from history, not a property of the
  airport a duty starts at.** `applyAcclimatisation` walks the whole timeline,
  and each duty's FDP table is re-derived against the zone the crew member was
  acclimated to **as at that duty's report time** — so landing somewhere cannot
  retroactively justify its own table. A pilot who night-stops once in London
  is not acclimated to London (Table B); one who has been there a week is
  (Table A). It runs between `mergeDutyPeriods` and `calculateAllRestPeriods`,
  because the rest calculation reads the corrected figures.

#### ONE derivation of the FDP maximum — `deriveMaxFDP`

Every stage goes through it: both duty-period producers, the overnight merge,
the acclimatisation pass, and the two hypothetical-duty builders. It exists
because the maximum used to be recomputed at each of those from whatever inputs
that stage happened to have, and they disagreed.

**A duty period carries TWO report times and they do different jobs.**

| | Field | Job |
|---|---|---|
| when the duty BEGAN | `reportTime` | `dutyMinutes`, the elapsed clock, the duty window |
| what Table A is ENTERED on | `fdpStartLocal` | para 14(1)'s "local time of start", in the DEPARTURE station's clock |

They differ whenever reporting slips, and para 10(a) is explicit about it:

> where the delay is less than 4 hours, the maximum permitted flight duty
> period is based on the **original** reporting time but the flight duty period
> **starts at the actual** reporting time

The reported bug was exactly this. TR566/567 on 12 Dec: scheduled out 14:50Z =
22:50 local, so report 21:50 local — Table A's **1500–2159** band, two sectors,
**12¼ hours**. The aircraft pushed back 23 minutes late, putting the ACTUAL
report at 22:13 local. The producer got it right; `applyAcclimatisation` then
re-derived the lookup from `reportTime`, landed in **2200–0559**, and reported a
maximum of **10:15** — below the 10:57 actually flown, so the pilot was shown an
exceedance they had not committed. `mergeAdjacentDutyPeriods` had the same
defect.

`deriveMaxFDP(dp, { acclimatedOffset })` takes the acclimatised zone as its ONLY
override, because that is the only thing a later stage knows that the producer
did not. Everything else — the band, the sectors, the sector lengths, the crew
complement — is read off the duty period. A duty carrying no `fdpStartLocal`
falls back to `reportTime`, which is the old behaviour and is wrong only for a
delayed report.

The report time also has to be moved into the **departure station's** clock: by the
departure's offset, since everything stored is UTC.

#### TWO report times, and paragraph 10

`reportTime` is when the duty BEGAN. `fdpStartLocal` is what Table A is ENTERED
on. They are different questions and para 10 is explicit about it:

> (a) where the delay is less than 4 hours, the maximum permitted flight duty
> period is based on the **original** reporting time but the flight duty period
> **starts at the actual** reporting time;
> (b) where the delay is 4 hours or more, the maximum … is based on the
> **actual** reporting time but the flight duty period **starts 4 hours after**
> the original reporting time

**The report defaults to the ROSTERED time** — `scheduledOut − PRE_FLIGHT_CHECK_MIN`
— not to `actualOut − 1h`, which is what it used to be. Deriving it from the
actual gate-out is right only when the company moved the report by exactly the
pushback delay; in the ordinary case of a late aircraft under a crew who
reported on time it slid the duty's start forward with the delay and made the
duty look SHORTER than it was. On the owner's TR566/567 duty that hid 23
minutes (10:57 against 11:20 on duty); a three-hour technical delay hides three
hours, and the panel then offers FDP remaining that does not exist.

`FlightLog.reportTime` records an actual report when the company moved it —
told to stay at the place of rest because the inbound is late. Precedence:

1. an explicit `flight.reportTime` on any sector of the duty,
2. `scheduledOut − 1h`,
3. `actualOut − 1h` (a hand-entered flight with no schedule).

A report moved PAST the schedule before anything has flown (told at home: 0850
instead of 0550) is that day's, and the legs go an hour after it
(`reportMinutesOf`, `outAfterReportMs` in `flight-day.ts`, read by `pushedOn`,
`estimateDutyIn` and Share Roster). It was read as the evening before, a duty of
over a day, and the Flight Deck lost the first leg, "before" its own duty. The
schedule stays: the maximum is on the original report (10(a)). A report EARLIER
than the usual minutes is the original one and enters the table; one on a later
sector, after the duty's first OUT, is not the duty's (27 Dec 2026).

Under 10(b) the FDP window opens BEFORE the crew member reports, so part of it
is already spent when they walk in. `DutyPeriod.fdpElapsedAtReport` carries
that, and `ActiveDuty` therefore has TWO clocks: `elapsedMinutes` (the crew duty
period, from report) and `fdpElapsedMinutes` (the FDP). They are equal on every
ordinary duty and only para 10(b) separates them.

#### Standby (paragraph 6)

**Standby is a DUTY period but not a FLIGHT duty period.** Paragraph 14's tables
never applied to it, so it carries `maxFdpMinutes: 0` and must never reach an
FDP gauge or an FDP exceedance check — read against a maximum of 0, a 12-hour
standby is a 12-hour exceedance of a limit that does not exist. Its own cap is
para 6(2)(a): **18 hours** for a flight crew member.

| | Field | Rule |
|---|---|---|
| what it really was | `dutyMinutes` | drives para 3 rest and the 18h cap |
| what reaches the limits | `countedDutyMinutes` | para 6(7) — **20%** of home standby |

`calculateRollingStats` sums `countedDutyMinutes ?? dutyMinutes`, so every
ordinary duty counts in full and only standby is discounted. Airport standby
counts **zero** separately, because para 6(3) folds it into the rest period or
the following FDP instead.

**A home standby is REST — called out or not.** The rest period runs straight
through it: it takes no rest requirement of its own and does not become the duty
the next one is measured against, so a flight after a standby rests from the
last duty actually flown. `isRestingStandby` is the test; `calculateAllRestPeriods`
and `calculateRestUntilLegal` are the two places that skip it. The 20% is
unaffected — "did you rest" and "how many hours have you worked" are different
questions and the schedule answers them in different paragraphs. A CALLED-OUT
standby is skipped too: it ends the moment the duty begins (6(6)), and treated as
the duty to rest from it put the gap between activation and report — less the
hour, so −1:00 — as the rest before the flight it became, and every called-out
standby read "rest short".

> **The OWNER'S RULING (Nov 2026), against the literal text.** The First
> Schedule's "duty" includes standby and a rest period is "free of all duties",
> so read literally a standby interrupts rest and a 12-hour one demands 12 hours
> after it under 3(1)(c). Both readings were put to the owner; the operator's
> practice is the one kept. It is the PERMISSIVE direction — written down, not
> assumed. For days off (para 5) a standby IS a duty: a day on standby is not a
> day "free of all duties".

**Para 6(6) — activation.** A standby that is called out ceases at the moment of
activation, so `truncateActivatedStandby` cuts it back to the following duty's
report before the 20% is taken. Left whole, those hours are counted twice: once
at 20% as standby and again in full as the duty they turned into.

Two callers need "was this called out": the FDP pipeline works in duty periods,
the roster page has schedule entries and flights. Both go through
`findActivationMinute` — `standby-activation.ts` is the roster's half — so the
rule cannot drift into two. It reads the ROSTERED report, so a pushback delay
does not move the activation and credit duty hours as standby.

**`mergeDutyPeriods` competes only on KIND.** It prefers the logbook for a date
and marks that date consumed, which is right for a schedule FLIGHT duty — an
alternative record of the same duty — and wrong for a standby, which is a
different duty that happens to share the day. And the day it shares with a
flight is exactly the day it was ACTIVATED on, so the one standby whose hours
needed accounting for was the one being dropped, and `truncateActivatedStandby`
never saw the pair.

**The dashboard gives standby its own band** (`DutyStatus.standby`), and RENDERS
it. Left in the flight-duty search it becomes the ACTIVE duty carrying
`maxFdpMinutes: 0`, so the panel reads as a flight duty whose limit failed to
compute — a dash where a pilot expects a number, on a duty paragraph 14 says
nothing about. But reading it as OFF DUTY is the worse error in the other
direction: the crew member is committed and contactable. The band gauges the
standby's own window, the rest clock keeps running beneath it (an un-called
standby is rest), and the annunciator says "On standby to HH:MM" rather than
"Nothing required".

`standbyKind()` is a code→`home`/`airport` lookup that currently returns `home`
for everything, which is what this operator rosters. It is a lookup rather than
a constant so the day airport standby appears it is a table entry, not a
rewrite.

Rest before a standby needs no special code: once the standby is a
`DutyPeriod` in the merged timeline, `calculateAllRestPeriods` checks it like
any other. That was the whole reason for tracking it.

#### The roster page is gone — its duties are logbook cards

See "The roster IS the logbook, with its duties on". The sticky month over a
day-by-day agenda (`RosterAgenda`) is retired; what it said survives on the
cards: a day off or leave reads "all day" (the report's 00:00–23:59 window was
two clocks for nothing), an activated standby says when it was called out, a
past sector with no times reads "not logged".

#### The roster holds NON-FLIGHT duties only

`userDb.scheduleEntries` was never removed — the table, the store, the roster
page and its MongoDB sync were all intact. What was missing was a writer (all
imports go to the logbook) and, before that, a parser stage: `schedule-parser`
offered every non-flight row to `tryExtractSimDuty` and dropped whatever was
not a simulator, so **standby had never been extracted at all**.

**Duties are hand-editable.** `components/roster/duty-detail-panel.tsx` adds and
edits one, in the DETAIL panel — beside the month on a tablet, the full-screen
overlay on a phone — the way a flight opens in the logbook (owner's request,
Oct 2026: the roster is `hasDetailPanel: true` now). The card is
swipe-to-delete. The form holds a DRAFT over the live entry (`useDraft`), so a
sync write cannot clobber an edit in progress and every field the pilot has not
touched follows the record. Selecting, adding and the phone's `__new__`
sentinel follow the crew page's pattern.
Deleting is a **soft** delete into Recently Deleted, like everything else the
pilot can delete — the old hard-delete rule held while these were import
bookkeeping the next report regenerates, and stopped holding the moment the
pilot could author them.

It now holds standby / ground / leave / off — and nothing else. **Flights stay
logbook-only.** The old roster was a parallel record of flights that had to be
reconciled against the logbook, and that reconciliation is what made it heavy;
a standby has no logbook counterpart, so there is nothing to reconcile.
`classifyGroundDuty` maps the company's codes, `ParsedGroundDuty` carries the
window in UTC (converting can move the DATE — 06:00 SGT is 22:00 the previous
day), and the executor writes them through the existing sync-aware
`bulkUpsertScheduleEntries`, keyed on date + dutyCode so a re-import updates
rather than duplicates.

#### Paragraph 4 — duties around the window of circadian low

Three First Schedule terms, all defined in **acclimated time**:

| | Definition |
|---|---|
| early start | a SCHEDULED departure commencing 0500–0659 |
| late finish | a SCHEDULED arrival ending 0100–0159 |
| window of circadian low | a TAKE-OFF or LANDING in 0200–0459 |

The last one is defined *in relation to a take-off or landing* — not to a duty
period and not to the cruise. A sector airborne at 2310 and landing at 0650 is
over the window for its whole middle and touches neither end of it.

A duty encompassing any of the three is **disruptive**, and para 4 asks for a
rest period of **24 hours inclusive of a local night** in two places: 4(1)(a)
before the first FDP of a SERIES, and 4(2) before the next disruptive FDP once
two consecutive ones are complete. Inside a series, 4(1)(b) hands every rest to
paragraph 3.

**A series runs between DAYS OFF** (the owner's reading, Nov 2026, replacing
"one disruptive duty is a series"): it begins after a rest of 34 hours
inclusive of a local night — a day off, para 5(1) — so 4(1)(a)'s 24 hours is
met by construction and an early start after an ordinary duty mid-block is
paragraph 3's. Read the other way, every disruptive duty after an ordinary one
asked for 24 hours where the operator's legal roster gave 15–18 — the "24
hours every now and then". The text supports either reading ("a series of
flight duty periods that encompass …"); this one is the operator's practice.
**Tested against the owner's 18 months of rosters (May 2025 – Nov 2026, 154
FDPs, 47 disruptive) with no failure**, on scheduled and on actual times; the
older readings each failed rostered rests. Two of those rosters decide it:
17 Feb 2026 (disruptive, 118h off, disruptive, 15h, disruptive) is legal only
because the day off ends the series; 27 Nov 2026 (two disruptive, two
ordinary on short rests, then 25:30 before a disruptive one) is the owed 24
hours given past the ordinary duties. Both are pinned in
`circadian-rest.test.ts`.

- **The classification happens in `applyAcclimatisation`, not at construction.**
  The duty period producers store the raw instants (`departureMs`, `arrivalMs`,
  `takeoffLandingMs`); only the whole timeline knows what clock to read them in.
- **4(2) is a STATE carried until the next day off** (`CircadianState`,
  `stepCircadian`, in `calculateAllRestPeriods` and `calculateRestUntilLegal`),
  because neither duty in a pair can see it. Two consecutive disruptive FDPs
  make the 24 hours OWED, and from then on EVERY disruptive FDP needs 24 hours
  inclusive of a local night before it until a day off (`isDayOffRest`, 34h
  with a local night) ends the series. An ordinary FDP breaks the RUN but does
  not discharge it ("prior to … the next FDP that encompasses" one), and
  neither does a 24-hour rest short of a day off. Non-FDP duties neither
  extend the run nor break it.
- **Early start and late finish read the SCHEDULE, never the actual times.**
  The definitions say "scheduled departure" / "scheduled arrival", so a delay
  cannot make one — an arrival planned for 0030 that blocks in at 0115 is not
  a late finish. They read the actual times, so every delayed late-night
  arrival became a late finish and para 4 asked for 24 hours — the owner's
  "24 hours every now and then" (Nov 2026). A flight with no schedule recorded
  (hand-entered) is judged on what it did. The window of circadian low reads
  the take-off and landing that HAPPENED. Each sequence wraps its own day, so
  an actual time is never read against a scheduled one.
- **Where a flight records no wheels time, the gate time and a usual taxi from
  it BOTH count** (`wheelsInstants`: OUT and OUT + 15, IN − 6 and IN) — every
  planned sector and older logbook rows carry out/in only, and a BLANK time
  (`""`, the canonical default) counts as none (`||`, not `??`). By the gate alone
  TR135, off blocks 0155 local, "never touched" the window it takes off in at
  0210. On the owner's 193 flown duties the plan now misses 1 that did touch it,
  where it missed 7, and no rest changed from legal to not (27 Dec 2026).

#### Verified correct

| | Source |
|---|---|
| Table A, all 32 cells | para 14(1)(a) |
| Table B, all 6 cells | para 14(1)(b) |
| Table C, all 20 cells | para 14(1A) |
| Long-sector count-as values | para 14(2) |
| Duty 90h/14d, 180h/28d — the FLIGHT crew figures | para 12(1) |
| Flight 100h/28d, 1000h/12mo | Reg 107 |
| 60 min pre-flight, 90 min pre+post | para 7(2) |
| Rest 10h / 12h / round-up / 24h and the ordering | para 3(1) |

Note para 12(2) gives CABIN crew 100h/14d and 200h/28d. The app is a FLIGHT
crew logbook and `DEFAULT_FTL_LIMITS` carries the flight-crew figures — do not
"correct" them to the cabin numbers.

#### Fixed in this pass (all were wrong in the permissive direction)

- **Rest sub-rules are CUMULATIVE, not alternatives.** Para 3(1) joins (a)–(d)
  with "and", so every applicable one must be met and the requirement is the
  LARGEST. Read as an if/else chain, an 11-hour duty followed by rest with no
  local night required only 3(c)'s 11 hours and ignored 3(b)'s 12.
- **Para 14(2) counts long sectorS, plural.** Only the longest was counted up,
  so a duty of two 8-hour sectors read as 3 effective sectors instead of 4 —
  an hour and a half of FDP the schedule does not allow. `calculateMaxFDP` now
  takes `sectorMinutes: number[]`; `longestSectorMinutes` remains for old
  callers.
- **Para 14(2) applies only to a crew that "only consists of 2 pilots".** The
  adjustment was being applied to augmented crews too (their ceiling comes from
  para 15) and is not named for Table C at all.
- **Para 15(3)(b): no extension without rest facilities.** The augmented
  extension was granted unconditionally. It now requires
  `inFlightRestFacilities === true` — unknown withholds it, because guessing in
  favour of a longer duty is the wrong way to be wrong. Nothing currently sets
  `augmentedCrew`, so this changes no existing figure.
- **A merged overnight duty dropped the long-sector adjustment.** The recompute
  in `mergeAdjacentDutyPeriods` had only the sector COUNT, so an over-long
  merged duty read as compliant. `DutyPeriod.sectorMinutes` now carries the
  lengths through the merge.
- **`includesLocalNight` was given the un-wrapped debrief date.** A duty
  crossing midnight debriefs the following day, and testing the night window
  against the wrong day picked the wrong rest rule (3a vs 3b).
- **The three First Schedule definitions above**, each of which shortened a
  required rest or raised an FDP maximum.
- **Paragraph 4 was not implemented at all.** A roster of consecutive early
  starts asked only for paragraph 3's 10 or 12 hours where the schedule
  requires 24 inclusive of a local night.
- **The FDP maximum was re-derived from the ACTUAL report time** by the merge
  and the acclimatisation pass, against para 10(a). Reported by the owner:
  10:15 shown on a duty entitled to 12:15, which also made a compliant 10:57
  duty read as an exceedance. Now one derivation (`deriveMaxFDP`) over one
  stored basis (`fdpStartLocal`).
- **A LOCAL_STATION schedule report's time was shifted by the departure
  offset**, double-counting it — eight hours, two bands of Table A, on a UTC+0
  departure.
- **A report before midnight UTC was clamped to 00:00Z.** The rostered report
  is the scheduled gate-out less an hour, and for a departure before 01:00Z it
  falls on the previous day — `Math.max(0, …)` moved it to midnight of the
  flight's date, dropping up to an hour of duty and entering Table A on the
  wrong local time (07:55 SGT read as 08:00 — across a band boundary). The duty
  now carries the date it was REPORTED for; its id stays on the flights' date.
- **`calculateRestUntilLegal` still had the if/else chain** the same pass fixed
  in `calculateRestPeriod` — so the countdown a pilot actually reads off the
  dashboard under-stated an 11-hour duty's rest by an hour, and measured the
  local night at home base rather than where the crew member was. It now builds
  the same candidate set, and folds in para 4 when the NEXT duty is known.

#### Known gaps — these need the OWNER's input, not a guess

- **Airport standby is written but inert.** Every code maps to `home`, which is
  what this operator rosters. Para 6(3) — airport standby is part of the rest
  period with adequate facilities and part of the following FDP without — is
  implemented as far as "counts zero separately"; the FDP-absorption half needs
  a real case to model against.
- **What the October report could NOT show** (checked for the ground-duty
  ruling): it carries two training days and no classroom course, so whether
  the company's Duty Hours count a course like LET3 is inferred from the
  training days. A re-import of a month with one (Feb 2026) says so by itself
  (`checkReportTotals`); whether it is one of their "Training Days" is unknown
  and is not counted as one.
- **Para 5(6)** (a disrupted flight may cut the ensuing day off by 4 hours if
  made up) is not modelled — whether a disruption was unforeseen is not in
  the record. Para 5(1)(b)'s "time taken to reach the accommodation" likewise.
- **Imports cannot mark positioning** — neither report seen so far flags it.
- **Para 13 / 3(2), the commander's discretion**, is recorded (see The
  Commander's Discretion). Its 3:00 and 2:00 are off the schedule text the
  owner supplied; the statute site refuses automated reads (24 Dec 2026), so
  what the paragraph asks to be REPORTED, and by when, is not quoted anywhere.
- **Para 4's "series" runs between days off** (owner's reading, Nov 2026,
  tested against 18 months of rosters — it replaced "one duty is a series"):
  see Paragraph 4 above. 4(1)(a) is then met by the day off that begins a
  series; only 4(2) can fail. The rosters could not tell whether a 24-hour rest
  short of a day off should end a series too; the stricter answer (it does not)
  is the one kept.
- **Acclimatisation is only as good as the roster's COVERAGE.**
  `acclimatisedOffsetMinutes` now walks the real duty history rather than
  assuming home base, but it reads a gap between two known duties as "free of
  duty" — so a period the app simply has no data for looks like three nights
  somewhere. With a complete roster loaded it is exact; with a partial one it
  can move a duty to Table A, which raises the maximum. It cannot be fixed
  without knowing where roster coverage begins and ends.
- **A rest period away from base may be over-reported.** The First Schedule's
  rest definition takes the SHORTER of "one hour after free of all duties" and
  "on reaching the designated accommodation". The app has no idea when a crew
  member reached their hotel, so it models the first limb only.

#### Audited against the full text (Nov 2026) — what changed

The owner supplied the Fifth Schedule and the First Schedule in full; every
clause was read against the code and `fifth-schedule-scenarios.test.ts` now
walks them as worked scenarios through the REAL pipeline (flight rows in;
duty periods, maxima, rests and days off out). The tables were already exact.
What was wrong or missing:

| Clause | Was | Is |
|---|---|---|
| FDP definition — "the last flight on which he or she is a crew member" | the FDP closed at the last arrival of ANY kind, so positioning home after the flying was charged against the maximum | closes at the last OPERATED on-blocks; the positioning is duty |
| para 2(1)(b) — positioning "immediately precedes a flight" | across a date boundary it stayed a separate duty (merge only joined like kinds), so its rest to the flight read short | `mergeAdjacentDutyPeriods` joins positioning and simulator duties INTO a flight duty |
| para 8 — positioning only | given the one-sector FDP maximum | `dutyKind: "positioning"`, a duty period with no maximum |
| para 9 — simulator | counted as a sector, given a pre-flight hour, and a session alone was an FDP with a one-sector maximum | not a sector; its window is the detail itself; ahead of flying it opens the FDP (9(2)); alone it is `dutyKind: "training"`, a duty counted in full, no maximum; on the timeline it is hatched and adds no flight time (`TimelineSector.simulator`) |
| para 4 — "consecutive flight duty periods" | a simulator or called-out standby between two early starts broke the run | non-FDPs neither extend nor end it (`isFlightDutyPeriod`) |
| para 6(6) + the standby ruling | a called-out standby was the duty the flight rested from → rest −1:00 | skipped like an un-called one |
| "acclimated" — 3 consecutive local nights free of duty | only nights inside ONE duty-free gap counted, so three London nights with day duties between never acclimated | the run of nights is carried across duties (`stepNights`); a night with a duty in it, or one in another zone, restarts it |
| para 5 — days off | not computed | `days-off.ts`, below |

**Para 5 is read off the timeline's own blocks** (`analyseDaysOff`), so the
warning and the picture cannot disagree. A day off is 34 hours free of all
duties with a local night, from an hour after the duty; each next one 24 hours
with a local night (`daysOffIn`). Checked: 5(4)(a) more than 7 SGT dates
worked between days off; 5(4)(b) fewer than 2 days off in any 14 SGT days;
5(4)(c) fewer than 8 in any 28 — under 6 a violation, 6–7 a CAUTION unless the
4 weeks before or after make the shortfall good; 5(5) back from 7 days or more
away (the last sector's airport off home base, `DEFAULT_HOME_BASE`) without 82
hours and 3 local nights before the next FDP. **Days off are found only
BETWEEN known duties**, and windows are judged only inside the span the duties
cover — missing data reads as free time, so it can only ever produce a day off,
never a violation. Standby is a duty here; local nights are SGT. The FDP page
lists findings from four weeks back in the same list as the forecast breaches
(tap → pointer), and a rest's detail counts the days off it holds.

#### Rolling windows are whole UTC DAYS (settled 31 Oct 2026)

`calculateRollingStats` and the timeline's index take the window as the
`days` UTC dates ending on the as-of instant's UTC date — the clock a duty's
`date` is keyed on. They compared each duty's LOCAL midnight against UTC-built
as-of instants, so in Singapore every 14/28/365-day window on the FDP chart
and in the Legality Check lost its oldest day (a duty 13 days back fell out of
the 14-day total), and west of UTC the forecast's local as-of gained one.
`rolling-windows.test.ts` runs them under six zones (`process.env.TZ`).

**An exceeded FDP is read through `isDutyExceedingLimits`** everywhere, and the
FDP through `fdpMinutesOf` (report → last on-blocks, plus para 10(b)'s spent
part). Its only other limit is a standby's 18 hours: it also read a "13-hour
single duty" (`maxSingleDutyHours`), which no paragraph contains — Table A
allows a 14-hour FDP —, so a legal long duty was drawn red on the timeline and
"over by" a negative figure (removed Dec 2026).

**Two standbys are one duty only where they overlap or meet**
(`mergeAdjacentDutyPeriods`): merged like flight duties under ten hours apart,
17 Jun 26's two read as one of 28 hours, with a 14-hour FDP maximum and only the
first one's 20% counted.

### The FDP page — ONE timeline, read at ONE pointer (Nov 2026)

`components/roster/duty-timeline.tsx` (model: `lib/utils/roster/duty-timeline.ts`,
`lib/utils/roster/rolling-at.ts`). The rolling limits chart and the duty Gantt
used to be two charts with two zooms; the owner asked for them in sync "both in
period and where it is focused", so they are ONE scroller on ONE time axis:

| | Shows |
|---|---|
| the header | the POINTER's instant ("Nov 4 03:11Z", the other clock under it: "11:11 SGT") beside − / + / Now — no "Timeline" title, and no Next Duty card above it (the row below says the same) |
| the state row | THREE fixed cells, never prose (`PointerStateRow`, `stateCells`): on duty, the leg (WSSS-RPLL) under its state / FDP x/max / Flight (a duty that is not an FDP — standby, simulator, positioning, ground — its code / Elapsed / Flight —); at rest, Next Duty / Next FDP x/max, both DIMMED / Rest x/minimum (from 100 hours, "19d 21h" (`formatRestSpan`, which the dashboard's rest figure uses too) under "Rest · Min 12:00" — "477:23/11…" did not fit a phone's third). A line of prose wrapped as it changed and moved the card's height |
| the tabs | Duty 14d, Duty 28d, Flight 28d, Flight 12m AS AT THE POINTER (`rollingAt`) — the same names the dashboard's limits band and the Legality Check use; the chosen one is drawn |
| the rolling chart | that limit's running total — flown solid, scheduled dashed yellow from now, what-if orange — against the limit line and its 90% |
| the deck | each duty bar (sign-on → sign-off) the full row height with its sectors' block time INSIDE it, full height too; the rest directly under it with no gap |

- **The pointer is the centre of the view, to the minute, at any zoom.** It is a
  fixed line over the scroller, and it HOLDS its instant through anything that
  moves the axis without a gesture — new data shifting where the axis starts,
  a resize — so a sync never slides the view out from under the reader; the readouts subscribe to a small store
  (`createPointerStore`) written on each scroll frame, so the chart itself
  re-renders only when what is drawn has to move on (a quarter of the view).
  Nothing on the page is a total "over the period in view" any more — the
  owner found that not useful.
- **The rolling total is a CONTINUOUS window at an INSTANT** (`rollingAt`):
  the `days` × 24 hours ending at the instant, each duty counted by the part of
  it inside (duty pro rata, flight as its sectors' block time). It climbs
  through a duty and rolls off the far end minute by minute; it used to be the
  pipeline's whole UTC dates, which dropped a day's duty at a midnight — the
  owner's "it jumps". Every 14 consecutive calendar days lie inside some 14 ×
  24h window, so its peak is never below the day figure the dashboard and the
  forecast use (`calculateRollingStats`, unchanged). Linear between
  breakpoints (a mark, and the same mark `days` later), so `rollingSeries`
  draws it exactly; `rolling-at.test.ts` pins it to the overlap definition.
  Ground duties count whole, standby its `countedDutyMinutes`.
- **Zoom is continuous** — a pinch follows the fingers' spread and holds the
  time under them (so it pans too), ctrl-wheel on a trackpad, − / + for a
  keyboard; 3 hours out to the WHOLE logbook to now (at least 180 days, at
  most 30 years — the owner: "see the entire history till present"; it was
  capped at 180 days). There are no 24h / 7d / 28d presets. Gridlines run the
  FULL height at the finest step that leaves room for its label (`gridStep`):
  hours as "08" in 10px with 30px between them (room for a date centred between two) (":00" on every line said
  nothing and cost the finer steps — the owner), then days as "4 Nov"
  (`formatDayAt`, no weekday or year) with 42px, then calendar MONTHS as
  "Nov 26" once a fortnight is too tight; midnights and months stronger.
- **The page's colours are the PALETTE's** (`fdp-colors.ts`, Dec 2026 — it
  kept a steel blue, a sage and a yellow of its own whatever palette the pilot
  chose), read as the Flight Deck's timeline reads them: a duty and its FDP in
  ink tints (13% / 24%, scheduled lighter and dashed), the flying flown in ink
  and still to fly in the ACCENT, the rolling line ink to now and accent ahead,
  the near-limit line amber, a breach the status red, a what-if `--chart-3`.
  The tabs' bars are dark cockpit (ink with room, amber from 80%, red at the
  limit — they were green). SVG takes a token through `style`, never an
  attribute.
- **Duty and FDP are drawn apart.** The duty bar runs sign-on → sign-off; the
  FDP inside it, darker, runs sign-on → the last on-blocks (`fdpEndMs`); what is
  left after it is the post-flight half hour, duty but not FDP. The flying sits
  inside that, full height.
- **A limit is GEOMETRY, not a colour, and it is the FDP's.** A duty still to
  come carries its maximum as a DOTTED outline to the latest on-blocks it allows
  (`fdpLimitMs` = the FDP's end moved by the FDP still in hand); a FLOWN duty
  draws no maximum (`showMax`), only the FDP past it struck red, ending at the
  last on-blocks with a red edge — never at the sign-off (the owner's report: a
  2-minute FDP breach was drawn over the post-flight half hour). The rest row
  starts where rest COMMENCES (`RestBefore.startMs`, an hour after sign-off —
  that hour is neither, so nothing is drawn), then the minimum solid
  (`minimumEndMs`), then the rest beyond it; a minimum past the next sign-on is
  struck red under the duty that came too soon. The minimum ends where the
  rest FIRST BECAME LEGAL — `earliestLegalRestEnd`, the same function the
  dashboard's "legal from" uses — not at commencement plus the requirement of
  the rest as finally provided: rest commencing 01:27 SGT after an 11-hour
  duty holds a night by the time it is over (11h), but none by its eleventh
  hour, so it was legal at 12, and the timeline drew it an hour early.
- **The state row says WHERE, not that.** On a flight duty the first cell's
  caption is the state (On Duty / Scheduled / What-If) and its value the leg at
  the pointer (`legAt`: the one in progress, else the next, else the last); a
  standby or ground duty its code ("SBYC"). At rest, the next duty and its FDP
  are DIMMED — what it will ask, not a clock running now. The header carries
  the other clock under the pointer's: SGT beside Zulu, Zulu beside SGT (which
  the pointer names).
  Axis labels are centred ON their gridline, which starts as a tick under it. Labels are "used/limit" in the pilot's duration
  format — a duty its FDP against its maximum, a rest against its minimum —
  and only where the label FITS its own bar or rest (`fits`): zoomed out, one
  per duty was "x:xx/xx:xx" over every few pixels. The rolling chart's fill
  runs on, fainter, BEHIND the duty and rest rows to the chart's floor, so the
  chart does not stop in a hard edge above the duties. A rest's detail names
  the rule that set its minimum (`REST_RULE_LABEL`) and whether it holds a
  local night (SGT).
- **"Scheduled", never "planned"**, in anything a pilot reads, as everywhere
  else in the app.
- **The axis runs three years either side of the logbook** (capped at
  `MAX_INNER_PX` around now at the finest scale); only what is within a view
  either side is drawn. "Now" brings the pointer back; a jump of more than a
  few views is instant, a short one smooth. Tapping the rolling chart brings
  that time to the pointer.
- **ONE findings list under the chart, in date order** (`FindingRow`): a
  forecast breach of ANY of the four limits — the first date per limit; a
  breach hidden behind another tab was not shown at all, and the same breach
  repeated day after day — and the para 5 findings, each "date · what" with
  its rule ("Reg 12a", "Para 5(4)(a)") on the right. A breach row switches to
  its limit's tab and brings the date to the pointer.
- **The Legality Check draws on it** (below): the page takes its `blocks` and
  `removed` as the `TimelineScenario`, and its `roster` for the forecast rows
  under the chart. An added duty (`SCENARIO_DUTY_PREFIX`) is in
  `FDP_COLORS.scenario` (`--chart-3`) with its flying as one span from the end
  of the pre-flight checks; a removed one is a dashed outline; the rolling line
  ahead takes the what-if's colour over the original's dashed accent; a strip
  names the result with a Clear. Closing the check KEEPS the what-if until it is
  cleared, and the form as it was (`LegalityDraft`) — on a phone the check
  covers the chart.
- **The blocks come from the same duty periods the limits were computed from**
  (`allDutyPeriods`, flown + `upcomingPlannedDuties`), and a rest is the
  pipeline's own `restBefore` where it has one. Ground duties are among them
  (`ground-duty.ts`), hatched like a standby.
- **Para 5 findings and the commander's discretion are read here too.** In
  the findings list, the days-off findings (`analyseDaysOff`, four weeks back
  on); in a duty's detail, whether an FDP over its maximum lies within the
  PIC's 3:00 (para 13) — "none for a schedule"; in a rest's detail, within the
  PIC's 2:00 (para 3(2), the local night satisfied where required), its rule,
  and the days off it holds. A simulator or positioning duty is named ("SIM",
  "POS" → Simulator / Positioning) and reads "Not a flight duty period".
- **The pilot's documents are on the same axis** (`lib/utils/roster/currency-lapses.ts`,
  the owner, Nov 2026). A currency's `expiryDate` is its LAST VALID DAY, so it
  lapses at 00:00 SGT the day after (`lapseOf`), drawn as an amber marker
  ("MEDICAL EXP"; a name over 12 letters by its code, "DG EXP") — RED once it has gone (before now). In the findings list, the first duty that FLIES on or after
  a lapse is a violation ("TR438 after Medical expires"), and so is one that lands
  after it ("TR125 lands after …", `sectorPast`; the Legality Check and the Flight
  Deck's "in duty" the same); otherwise a lapse
  inside its own warning window is a caution. A simulator session or a ground
  duty never counts — it may be the renewal itself — and a standby only flies
  once called out.
- **The rest after the LAST duty is drawn too** (`DutyBlock.restAfter`, the
  owner's feedback). Every other rest is the `restBefore` of the duty that
  ends it, so after the last one the chart drew nothing. It commences an hour
  after sign-off with para 3's minimum after that duty solid (`earliestLegalRestEnd`;
  para 4 needs a disruptive duty AHEAD, and there is none), then runs on,
  faded at the edge of what is drawn. The pointer reads it as a rest with no
  next duty; a tap opens "Rest After the Last Duty".
- **A tapped duty or rest expands IN PLACE under the chart**, over the findings (under them a phone had it off the screen: the tap did nothing, 1 Jan 2027); a finding tapped with the chart scrolled away brings it back — sign-on,
  sign-off, FDP against its maximum, latest sign-off, sectors; a rest's length,
  minimum and when it ends, and the duties before and after it — an exception
  to Main / Detail, because the FDP page gives the detail panel to the Quick
  Check only. Every tap target is at least 28px wide (`hit`).

### OCR engine

The engine is now the app's own pipeline over the PP-OCRv4 models (Camera OCR
› The engine is ours). The owner had asked about **PaddleOCR JS**; the
assessment on record:

- The speed gap in the PaddleOCR web demo is mostly **server hardware**, not the
  engine. Locally the cost is dominated by **model load** and by how many boxes
  are RECOGNISED — which is why skipping the keypad was the win, not a new
  engine. Paddle's JS models are the same family and comparable in size.
- The extractors take `{text, box, confidence}` so they are engine-shaped, but
  the digit repair (`O`→`0`, `I`→`1`) and row-grouping tolerances are tuned to
  these models' output. Real photos are fixtures (`OCR_ENGINE=1 pnpm test`) —
  any change of model, detection size or threshold has to read all seven.

### Deferred design work (owner-approved to-do)

- **Fewer "USE x:xx" buttons in the flight form's TIME section — DONE (Nov
  2026)**, once the owner asked for the audit's findings to be acted on. The
  section leads with the categories the flight HOLDS and the role time of the
  seat it is logged in (`leadsTimeSection`, `logbook-rules.ts`); every other
  category the rules keep waits behind ONE row, "More Categories 7", which
  opens them in place with their USE buttons as before. Nothing holding a
  figure is ever folded, and the fold is per flight (a mounted form showing
  the next flight starts folded). Considered and NOT done, on purpose: hiding
  the empty Scheduled Out / In rows on a flown flight — a row that is
  sometimes there and sometimes not is a row to hunt for. The counts fold the
  same way since 25 Dec 2026 ("Said once, and folded away").

- **The split-view detail panel on every route** — no longer deferred: the
  owner set the rule (Oct 2026), see "Main / Detail on every page".

### Performance work surveyed but NOT actioned (audit trail)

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

### Lower-priority items (not yet actioned)

- **Multi-device gaps from the Oct 2026 audit.** Closed since: an IMPORTED
  duty is created under a derived id (`importedDutyId` — `duty:<date>:<code>`),
  so two devices importing one report before syncing land on one record (and
  `decidePush` lets a purged derived id be recreated, as for comparisons); the
  pilot's own card is chosen by ONE rule everywhere (`pickSelfCard` — the most
  recently changed flagged card), and saving a self card clears every other
  flag; `putManyWithSync` sends an update of a row this device does not hold
  as a field PATCH from base 0, not a whole record that cleared every key the
  import did not carry. Still open: the auto-fill switches are per device while
  the times they produce are shared (with `formPatch` a form only sends a
  recalculation the user's own edit caused, which narrows it), and the
  keepalive flush on `pagehide` takes no lock (harmless — it never deletes
  queue rows).

- **`discrepancies.resolved` boolean secondary index** (`lib/db/user-db.ts`) —
  IndexedDB can't key a boolean, so the index is inert (same class as the
  airports `isFavorite` bug already fixed). Not a live bug today (all readers use
  `.filter()`, not `.where()`), but removing it needs a Dexie version bump, so
  it's deferred. Do **not** add a `where("resolved")` query against it.
- **Logbook CSV `remarks`** (`lib/utils/parsers/logbook-parser-v2.ts:224-225`) —
  `synthType` and `remarks` both read `cols[17]`. Confirmed against the real
  Scoot "Crew Logbook Report" export: that format has **18 columns and no
  remarks column** (col 16/17 are SYNTH. DEVICES Time/Type). So this is harmless
  redundancy, not data loss — left as-is.
- **Crew logbook CSV times are UTC** (now checked, see "Everything stored is UTC") — verified
  by cross-referencing the crew logbook export against the three **labeled**
  schedule reports (UTC / Local Base / Local Station) for the same flights: the
  logbook's dep/arr times match the **UTC** report exactly (e.g. 02/04 SIN→BKK
  `04:49→07:22`; 03/04 SIN→CJB arrival `17:13`, and `17:13 UTC + 5:30 = 22:43` =
  the Local-Station CJB local arrival). So storing them verbatim as UTC (the
  parser's `// logbook is already UTC` comment) is **correct** — there is no
  local→UTC conversion to apply here, unlike the schedule report which carries an
  explicit time-frame header and is normalized via `time-reference-normalizer`.
  (An earlier audit guessed these were local station times; that was a false
  positive.)
- **Clearing a field on the server needs a CURRENT client.** A push from a
  build that declares `SYNC_SCHEMA_VERSION` replaces the stored document, so a
  cleared key is cleared (this fixed `unresolveDiscrepancy`'s leftover
  resolution metadata). A push from an OLDER build is merged, exactly as `$set`
  was, so the `null` sentinel convention (`deletedAt`, `acceptedAt`) stays: it
  is what makes a clear survive that path. Keep writing `null`, not `undefined`.
- **A same-field conflict is settled by device clocks.** Only there: pulls
  rebase and patches merge without consulting a clock. A fast clock is capped
  5 minutes past the server's for the tiebreak; a slow one simply loses ties.
  The losing value is in `syncConflicts`, and shown (below, "What lost").
- **Service worker — still to verify on a real device, offline.** The Oct 2026
  pass changed it (below); a bad SW is hard to roll back, so confirm a cold
  offline start of every route and one update cycle on an installed iPhone
  before trusting it. Still open: navigations are served cache-first, so the first
  launch after a deploy starts on the PREVIOUS build's HTML before it moves to
  the new one. `STATIC_CACHE` is unbounded (one entry per full-URL
  navigation).

## PWA Details

**Offline and update rules (Oct 2026 audit):**

- **A new service worker WAITS.** `install` no longer calls `skipWaiting()`:
  it activated under every open tab and the page reloads on
  `controllerchange`, so a deploy reloaded the app mid-edit. The page reloads
  only for an update the user asked for (`applyServiceWorkerUpdate`'s own
  listener), never on the FIRST install's `clients.claim` — that
  restarted a new user's registration or passkey ceremony once the OCR models
  had downloaded. A worker already waiting at load shows the update banner.
- **An app left open is told of a newer BUILD** (`NEWER_BUILD`, 2 Jan 2027). Most
  deploys leave `sw.js` alone, so no new worker installs, and an iPad never closed
  ran last week's version until it was. On the hourly check, or coming back after
  an hour, the worker fetches the page it is on, and if another build answers, keeps
  that page with its files and says so: the same banner, and Update starts from the
  page already kept.
- **Update answers the TAP** (`applyServiceWorkerUpdate`; the owner, Dec 2026:
  "clicking update doesn't collapse the banner and not sure if there's any
  update"). The banner goes at once and a toast says "Updating…"; the new
  worker is told to take over and the page reloads on `controllerchange`, on
  its `activated`, or after 4s, whichever is first — and straight away when
  no worker is waiting (another tab already activated it, which is what left
  the tap doing nothing). After the reload, "Updated to the latest version"
  (`announceUpdated`, a sessionStorage flag). The reload takes the screen with
  it (31 Dec 2026), so a form not saved or a signature drawn is asked about
  first, "Medical not saved · Update Anyway" (`holdUnsaved` / `unsavedNow`,
  `lib/utils/unsaved.ts`), and it never comes within a second of the tap: a
  flight edited just before has saved itself.
- **The update banner MOVES the whole app down** (31 Dec 2026, the owner: "with
  the "upgrade" banner flight deck expanded card "broke""). Opening a card
  measured how far the timeline was from where it sticks down the SCREEN, so
  under the banner it scrolled the deck down by the banner's height each time
  and grew the card from the wrong place. A position is compared within the
  scroller (its own rect taken off), never with the screen's top. An open card
  follows the banner in the same frame: the page's box and the deck's probe are
  observed as well as the deck (`flushSync(remeasure)`), and the surface's box is
  motion values set by `jump` (`WidgetSheet`; left to `animate` it was over the
  timeline for two frames). Check: a page drawn under the banner on a screen that
  much taller is the page without it, pixel for pixel (23 phone screens were).
- **`/_next/static` chunks live in `ASSET_CACHE`, apart from the 150-entry
  dynamic FIFO.** A hit never re-puts, so the oldest entries were the
  framework and main-app chunks, and a month of per-flight pages evicted them:
  an offline cold start then got cached HTML and a 503 for main-app.js.
  It holds about three builds (600 entries; a build is ~160 files), trimmed
  oldest first to 90% — but never a file a cached page names
  (`trimAssetCache`): a file unchanged across deploys keeps its FIRST entry,
  so plain FIFO would drop exactly the files every page still starts from.
- **A cached page is served only with ALL its files** (`assetsOf`,
  `missingAssets`, `storePage` in `sw.js`, Dec 2026). Pages are cache-first
  and Vercel's production domain serves only the CURRENT deploy's
  `/_next/static` files, so a cached page whose scripts the worker did not hold
  opened BLANK after two deploys between launches (measured: five core chunks
  404, nothing on screen). Now a page is served from the cache only when every
  script and stylesheet it names is cached; otherwise the network is asked
  first (4s), the cached page the fallback. A page is STORED — the background
  refresh, `CACHE_PAGES` — only after its files are, so the cache never holds
  a page it cannot start. The page also hands the worker the files it started
  from (`CACHE_ASSETS`, at idle): on a first visit, before the worker
  controlled it, none of them passed through the worker.
- **A page's own code counts among its files** (25 Dec 2026). `ASSET_RE` stopped
  at a ")", and every signed-in page's code is under `app/(app)/`, so no page was
  ever stored or checked with its own chunk: with no signal, a page not yet
  opened on that build died, the recovery then dropped its cached copy, and the
  Flight Deck opened at its address. `healCaches` now also fetches a page of this
  build whose files are missing, the flight shell is stored with its own, and
  `recoverFromChunkError` drops nothing when the server does not answer
  (`NEEDS_CONNECTION`). Tested by a fresh profile that opened only the Flight
  Deck, then cold-started every route offline
  (`PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1`, so stubs reach the worker).
- **The PDF reader is fetched ahead** (`lib/utils/pdf-reader.ts`): two chunks,
  ~530KB gzipped, at idle on the Briefing and Import pages, once per build,
  mobile data included, not with Data Saver. A PDF saved to the phone at the gate
  is then read in the air.
- **A launch that ran an older build moves to the new one before first use.**
  The router answers a page payload from another build with a full RELOAD, so
  after a deploy the first tab tap reloaded the app. When the background
  refresh stores a page of a NEWER build, the worker says so (`CACHED_BUILD`,
  also the answer to the page's `WHICH_BUILD` as it starts), and the page
  reloads onto it — only before anything has been touched, in the first 30s,
  at most once a minute (`ooo:sw-build-reload-at`). Measured: the move lands
  inside the first second, and no tap reloads after it.
- **A network that is there but does not answer is treated as DOWN**
  (`netLooksDown`, `sw.js`; the owner, Dec 2026: in the air out of airplane
  mode "many of the functions stopped working until I turn airplane mode on
  and restart the PWA"). The phone says online — a far-off cell tower, an
  in-flight Wi-Fi with no plan — so the page never treated it as offline,
  and the worker waited on the network: a flight's page and an uncached
  file with no time limit, each page payload 4s. Every network read is
  timed now (`fetchWithin`, the HEADERS only, so a slow link that has
  started answering streams its body); a timeout or a failed connection
  marks the network down for a window that GROWS while the failures go on
  (`NET_DOWN_STEPS_MS`: 45s, then 2 min, then 5 min; the audit, 21 Dec 2026:
  a fixed 45s brought the 4s stall back every 45s of a flight), during which whatever
  has a cached answer gets it AT ONCE and the rest get a short wait
  (`patienceMs`: 4s, an API read 8s, else 30s); the first answer marks it up.
  An abort by the page says nothing about the network. The SYNC reads the
  same state: a cycle whose request failed or got the worker's offline stub
  (`X-SW-Offline`) ends "offline", not "error" — "Sync failed" for a whole
  flight was the badge calling no internet a fault (`unreachable` in
  `sync-service.ts`) — and the Flight Deck's re-checks (gates, weather) are
  greyed while the sync says offline (`WidgetAction.online`).
- **Weather is kept on the device** (`hooks/use-airport-weather.ts`,
  localStorage, 60 stations, 36h): `/api/` stays network-only, so before this
  an offline reload left the Weather section and the wind card empty. The
  copy shows as "Saved copy · checked 3h 12m ago" once an ask has failed.
- **Page payloads (RSC requests) are NETWORK-FIRST** (4s, the cache the
  offline fallback). Served cache-first, a payload from an earlier deploy
  turned the first tap into that reload. The router keeps what it fetched for
  the life of the page (`staleTimes`), so this is about one request per page
  per launch, mostly the idle prefetch.
- **The catch-all caches SAME-ORIGIN only.**
- **Inter is the app's own** (`public/fonts/inter/`, Dec 2026): the Latin
  faces are precached, the rest cached on first use like any same-origin file.
- **The OCR files are NOT fetched by the worker's install** (Muse audit, Dec
  2026): it downloaded ~27MB for every visitor, the sign-in page's included.
  The SIGNED-IN app asks (`OCRModelsPreloader` in the `(app)` layout →
  `CACHE_OCR_MODELS`; `checkStorageOnLaunch` → `HEAL_CACHES` with `models:
  true`) at idle, only when `mayFetchOfflineOcr` (`lib/ocr/offline-download.ts`)
  says the network is not metered or data-saving and the storage has room
  four times over. Settings › Storage & Offline says whether offline photo
  reading is ready and downloads it by hand. An install that already holds
  the files still refreshes a changed one (`refreshModel`).
- **The caches are named `oooi-*`** (were `skylog-*`). The install COPIES each
  old cache into its new name (`adoptOldCaches`) before the activate deletes
  the old ones, so the rename re-downloads nothing.
- **Security headers** (`next.config.mjs`): nosniff, never framed
  (`X-Frame-Options: DENY` + `frame-ancestors 'none'`), `Referrer-Policy`,
  a `Permissions-Policy` off the microphone and location, and the full
  CSP, ENFORCED since Jan 2027 (`CONTENT_SECURITY_POLICY`; report-only before).
  Everything is same-origin, so a script, a picture or a request from anywhere
  else is refused: nineteen pages, a PDF import, a photo read on the device and
  the three exports ran under it with nothing blocked. A new outside source has
  to be added there, and tried in the BUILT app (development alone allows `eval`).
  The fixed models and keys (`ch_PP-OCRv4_*`, `ppocr_keys_v1.txt`) and the
  fonts are cached for a year (a new one is a new name); the ONNX runtime is
  not — it follows `onnxruntime-web` at the same URL.
- **The manifest** is not orientation-locked (`"any"`; iOS never read it, and
  "portrait-primary" held Android tablets upright), has a SOLID square
  maskable icon (`icon-maskable-*.png` — the rounded one's corners showed
  through on Android launchers) and Android shortcuts: Capture Times
  (`/logbook?capture=1`, the re-audit, Dec 2026 — see Camera OCR), New Flight
  (`/logbook?new=flight`, the logbook's own Add) and Logbook. It takes a
  shared photo (`share_target`). No `window-controls-overlay` and no
  `edge_side_panel` (the re-audit): nothing lays out around
  `titlebar-area-*`, so a desktop install put the header under the window's
  own controls — a desktop install is a plain standalone window. iOS gets a solid
  180px `apple-touch-icon.png`; `/favicon.ico` exists.
- **Every route is cached for an offline cold start** (`OFFLINE_PAGES` in
  `auth-provider.tsx`), not just the five list tabs.
- **`navigator.storage.persist()` is requested** at sign-in and boot. Without
  it IndexedDB — and the sync queue in it — is best-effort and evictable.
- **A launch CHECKS the offline cache instead of re-filling it**
  (`checkStorageOnLaunch`, `lib/storage/durability.ts`, at idle a few
  seconds in, online only): persistence asked, the storage estimate logged,
  and `HEAL_CACHES` to the worker (`healCaches`) — it puts back a precache
  file, an OCR model, a page or a shell only when MISSING (the browser may
  have evicted part of the storage) or, for a page, of another build than
  the one running, and trims the caches when storage is at 80% of the quota.
  A signed-in launch used to send `CACHE_PAGES`: every offline page and the
  shells over the network on every start. `CACHE_PAGES` is still sent once
  after a sign-in. A wiped IndexedDB heals by itself (no cursors → a full
  pull).
- **An OCR model is re-downloaded only when it CHANGED** (`refreshModel` in
  sw.js, asked with the cached copy's ETag). The install ran on every worker
  update and fetched all five files (~16MB) whatever the cache held; the
  runtime files must still follow a new onnxruntime-web, which is why they
  are re-asked rather than skipped.
- **iOS launch screens** (`apple-touch-startup-image`,
  `scripts/generate-startup-images.mjs` → `public/splash/`,
  `lib/pwa/startup-images.ts`, `appleWebApp.startupImage`): the app's EMPTY
  FRAME per device — the header band (`#090a0d`, `--chrome`, the status
  bar's colour) down to where the bar ends (the top inset + `--bar-h`) and
  the sheet (`#17191c`, `--background`) with its rounded top corners — so
  the first paint lands on the same picture rather than after a white
  screen. 22 devices × 2 orientations, ~187KB. The default palette's dark
  half: regenerate after changing it, and add a new iPhone's size to the
  table (one missing gets the white screen). Android's splash and its
  navigation bar are the manifest's `background_color` / `theme_color`, both
  the SHEET of the theme on screen (below). The stale `#05080B` (the tile colour, the global
  error page) is gone.
- **The offline OCR engine's code is fetched while online** (`warmBrowserOCR`,
  at idle, after a 3s floor — it starts the OCR worker, which pulls its own
  chunk and ONNX Runtime's JavaScript), and a failed load is retried rather
  than cached as the answer. The models and the WASM runtime are precached by
  the service worker at install.
- **The install banner sits ABOVE the edge-to-edge chrome, and the chrome
  knows it** (`pwa-install-prompt.tsx`, a browser tab only). It is in layout
  flow at the top of the shell, so the panels move down with it — but every
  VIEWPORT-fixed surface did not: the mobile flight overlay, the signature
  pad, the duty dialog and the import review were all anchored to the top of
  the screen, under the banner. While it is up it publishes
  `--install-banner-height` (fixed surfaces add it) and zeroes `--top-inset`:
  the banner is topmost, so IT clears the status bar, and `--chrome-top`,
  `.pt-chrome-bar`, `.pt-safe` and the nav pill read `--top-inset` instead of
  the raw `env(safe-area-inset-top)` so they do not clear it a second time.
  A new fixed surface under the banner reads those two variables, never the
  env() directly.
- **Chromium's install offer is captured at MODULE scope and spent on the
  first tap.** `beforeinstallprompt` can fire before hydration (a mount-effect
  listener missed it, so the banner never showed), and `prompt()` works ONCE
  per event — keeping the event after a declined dialog left an Install
  button that threw. A declined dialog counts as a dismissal (7 days). The
  "Open" button that appeared after `appinstalled` is gone: a tab cannot launch
  the installed app, so it only reloaded the page.
- **A database that fails to open is retried and SAID** (`retryDBOpen`,
  `StorageNotice`). It used to be final, and every page showed its EMPTY state
  — "NO FLIGHTS YET" over a full logbook.

- **Service worker** (`public/sw.js`): precaches static assets, login page, and OCR models; runtime caches app routes and CDN resources; versioned caches (v4)
- **Manifest** (`/manifest.json`, rewritten to `/api/manifest`, built by `lib/pwa/manifest.ts`): standalone display mode (no window controls overlay, Dec 2026) — answered PER DEVICE.
- **Android's navigation bar follows the theme** (the owner, Dec 2026: "mine is black while the other PWA … is light blue. Make it theme aware"). Chrome paints an installed app's navigation bar (the gesture area) with the manifest's `theme_color` and its window with `background_color` — the page's `<meta name="theme-color">` reaches the STATUS bar only. The static manifest carried the dark band (#090a0d), so a light theme sat over a black bar. Now the boot script keeps a cookie, `oooi-bar` (`BAR_COOKIE`), on the SHEET's colour (`--background`, `paletteSheetHex`, `DEFAULT_SHEET` #f8f9fb / #121417) of the mode on screen — the sheet is what meets the bar at the foot of the screen, as the band meets the status bar at the top — and `/api/manifest` answers `theme_color` and `background_color` with it (the dark sheet without one). The link is `crossOrigin="use-credentials"` (the root layout, not `metadata.manifest`): a manifest is fetched WITHOUT cookies otherwise. The worker serves it network-first. The URL stays `/manifest.json`, the one every installed app was made from. Chrome takes a changed manifest only when it next checks the installed app for updates (about daily; a reinstall at once), so a colour in the manifest follows a theme change then, not on the tap — the owner's dark deck over a LIGHT gesture bar (Dec 2026). So a device whose theme FOLLOWS THE PHONE ("System") keeps the cookie on `system` and its manifest names NO `theme_color`: Chrome then leaves the bar to the platform, which follows the phone's light or dark mode at once — the mode the app is drawn in. Only a theme forced against the phone carries its sheet's colour, and that changes when the pilot changes it. A manifest has one colour and no dark variant (the spec's override is implemented nowhere, Dec 2026; reports from other apps: Chrome 153–155 black, 156+ `theme_color` when present, else the phone's), so there is no third way. Appearance's mode buttons re-run the sync (`syncThemeColor`) because System ⇄ the same mode moves no class. Measured in Chromium: the light sheet in light, the dark sheet in dark, no `theme_color` in System.
- **Offline fallback**: full offline operation with cached data; `offline.html` as last resort
- **OCR models** (~16MB): cached by service worker after first load

### Wide screens and the iPad (Dec 2026)

The owner's iPad (iOS 27, installed, 1180 css px held sideways) looked "terribly
off" beside the Pixel. What changed, and the rules it leaves:

- **No top nav, and no tab bar from 720px.** The tab pill in the header row
  with a pushing sidebar at 1120px and up is retired (`TOP_NAV = false`,
  `hooks/use-is-desktop.ts`; the owner: "top nav not that applicable
  anymore. we're having header and title again"), so `useDesktopPill()` is
  false everywhere and `data-pill-top` and the pill's header clearance are
  inert. The pill in the row had narrowed the header's main region to half
  the screen less the pill: the Aircraft page's title sat clipped behind its
  search field. A PHONE (below 720) keeps its shape: the drawer at the
  header's top left, the tab bar at the foot, the sidebar over the page. A
  TABLET (720 and up) has no tab bar at all and a sidebar of its own,
  `TabletSidebar` in `nav-pill.tsx` (the owner: "it should have its own
  proper drawer instead of an overlay. on the ipad there is no need for any
  nav pill", with a video of the Claude app at each width): it sits BESIDE
  the page and pushes it (`usePushedBy` from 720, the shell's spacer,
  `usePushShift`), stays open across pages, remembered (`useSidebar`). ONE drawer
  button at a time (the owner: "having 2 drawer icons beside each other
  doesnt make sense"): closed, the header's drawer opens it; open, the
  header's drawer is gone and the toggle at the sidebar's own top closes it
  (`HeaderLeading` returns nothing from 720 while it is open; a Back still
  shows). Where both panels do not fit beside it
  (below 920, `useSplitBesideSidebar` — an iPad held upright) the main panel
  takes what is left (`oneBesideSidebar` → `data-main-full`, the group's
  720px floor off), and a record opened then closes the sidebar so its panel
  comes back — on the TAP (`onRecordOpened`), the row already lit and a New form
  (`showDetailPanel`) included; the detail's header region is hidden meanwhile. With no bar, `--chrome-bottom` / `--deck-bottom` owe only the
  home indicator from 720px (globals.css).
- **EXPAND** (27 Dec 2026, the owner's yes): the first button of the detail's
  header while a record is open (`DetailLeading`, `components/detail-expand.tsx`;
  after its Close, where it has one). The record takes the whole width OVER the
  main panel, which keeps its layout under it (`data-detail-wide`,
  `split-panels.tsx`), so the list comes back untouched; "Show Both Panels"
  brings it back. It slides on a transform both ways (`useExpandSlide`). Kept
  for the page it was asked on (`wideAt`): a picker opened from an expanded
  flight has both panels, its Back finds the flight expanded; closing the record
  ends it. Content stops at `WIDE_CONTENT_PX` (900), centred by
  `--panel-gutter`. The Flight Deck's open card is set aside under it
  (`useIsDetailWide`).
- **The desktop detail has a Close where nothing else replaces it.** A page
  whose detail is not one of a list's rows gives its close with
  `useDesktopDetailClose` (`lib/layout/panel-mode.ts`), and the shell draws
  an × at the start of the detail's header (`.header-bar-grid-detail`'s
  first cell). The Flight Deck's flight (Close is `backFromDetail`, so the
  entry the open pushed goes too) and the FDP page's Legality Check use it. A
  flight opened from a deck card on a desktop had no way out.
- **A deck card is set aside under a flight on a PHONE only** (`cardAside`
  needs `!isDesktop`). Beside a detail panel the flight is next to the deck,
  so the card stays in reach; set aside, it was invisible and a tap on
  another tile opened another invisible card. The card's place and its
  tile's are read again whenever the deck changes size (a ResizeObserver on
  the deck), as a flight opening narrows the main panel with no window
  resize.
- **The status bar stays translucent.** A round of this work made it solid
  (`statusBarStyle: "black"`, dropping `BottomEdgeBlur`) for an iOS 27 bug in
  the system's progressive blur under it; iOS 27.3 fixed that, and the owner
  asked for it back ("so we can get the native top and bottom blur back").
- **The docked title is SET at 17px**, not the 28.8px title scaled down
  (its own span, `data-title-bar`, `header-title.tsx`): WebKit left the scaled
  copy soft, and the docked title read as blurred and doubled. In flight it is
  the large type (`data-title-fly`).
- **The flight runs on the SCROLL** (`flyOnScroll`: a `ScrollTimeline`, iOS 26
  and Chrome 115; 27 Dec 2026, the owner: the Claude app is "a lot smoother"),
  not on scroll events, which put it a frame or more behind the sheet. The
  listener only swaps what is shown at the two ends, and writes the transform
  itself where there is no timeline.
- **The header search grows by a SKIN, not a clip** (`animateSkin`,
  `header-search.tsx`): two round ends that move and a middle that
  stretches, transforms only. Blink composites a `clip-path` animation, WebKit
  repaints it every frame on the main thread — smooth on the Pixel, janky on
  the iPad. Same shape on every engine. While the skin draws, the field's own
  fill is lifted with its `transition` OFF (`.header-control` transitions
  its background for the tap's tint): with it on, the fill faded out and
  back in round every open and close, a blink on every phone.

### One look on every platform

iOS and Android render the app **identically**. There is no engine sniff, no
`@supports (-webkit-touch-callout: none)` (the WebKit-only hack), and no
material or layout that one browser gets and another doesn't. Vendor-prefixed
properties are fine where they are paired with the standard one or simply inert
elsewhere (`-webkit-overflow-scrolling`, `::-webkit-scrollbar`) — what is not
fine is a rule whose *effect* only lands on one platform.

Three of those were removed: the date-field height and the focused-field
`touch-action`, both gated to WebKit so Android quietly rendered a shorter
input and a laggier tap; and the `.squircle` helpers, which masked with the
Chromium-only Houdini `paint(squircle)` worklet that was never registered, so
the class did nothing anywhere.

The legitimate exceptions are all cases where the OS itself differs, not the
app's look:

- `components/pwa-install-prompt.tsx` — adding to the home screen is a
  genuinely different flow per OS (iOS: Share → Add to Home Screen; Android:
  browser menu → Install app, via `beforeinstallprompt`), so it detects the
  platform to show the right instructions. Do not "unify" it, or iOS users lose
  the only path to installing.
- `components/bottom-edge-blur.tsx` — keys off a real bottom safe-area inset,
  which only an installed iOS app has. Android's window already excludes its
  gesture bar, so there is no band to fade toward and nothing renders. Same
  rule, different OS geometry.

### The polish pass (23 Dec 2026)

Every page, overlay, empty state and the sign-in screen looked at on a phone
and an iPad in both themes ("make the entire PWA UI/UX more polished and
refined"). What it settled:

- **A total is written as the rows it adds up** — `formatMinutesDisplay`
  (`lib/utils/time.ts`), the pilot's Durations format. The Summary read
  "71.6 h block" over a list of 8:00s, and the Legality Check "96.5h / 90h" beside
  a page saying 96:30/90:00. `formatDecimalHours` is gone.
- **The Summary's blocks are the app's groups** (`FormSection`, the caption
  outside), its flights rows of one.
- **A date is picked as a time is**: the sheet is named for its ROW, and over
  the wheels sit the whole date with its WEEKDAY and a Today capsule.
- **The first thing under a title starts at 16px on every page** — the reference
  lists pull up by their rows' own `pt-0.5` (`-mt-0.5`), the logbook's empty state
  has no gap of its own. Free text between cards is `px-1`, on the title's line.
- **Not in force yet is `--:--` for every figure**, not Total Time alone: Night,
  Day and the role times on a flight not flown.
- **Unavailable is said**: Passkeys and Member Since pulsed or stood blank for
  ever offline.
- **A panel set on a fresh LOAD is kept** (`use-detail-panel.tsx`): the
  provider's reset ran after the page had filled it, so reloading Account with
  Profile open lit the row over "Select a section".
- **An unknown record says so even over an empty list** (Aircraft).
- **A sector's length on its solid bar is the bar's contrast ink** (FDP
  timeline, `ON_SECTOR`); the halo is for a label over a tint.
- **A leg's block comes back where the late figures have given way**
  (`LegCardBody`, under 17rem with no "Live"): it was hidden for room nothing used.

### Controls that did nothing (the audit of 24 Dec 2026)

After INIT B's EXTRA (a figure read off a line that is always blank), every
setting, menu item and choice was asked one question: what READS it. Settled:

| Was | Is |
|---|---|
| Settings › Duty Time Defaults: Report and Debrief minutes nothing read; a Regulation (FAA, EASA) that moved only the FDP page's four hour limits while the FDP maximum, the rest and the Flight Deck stayed CAAS | **Company Rules** (below): the minutes are real and dated; the regulation is said, not chosen |
| Coordinate Format: read by nothing | `formatCoordinates` (`lib/utils/coordinates.ts`) on the airport page |
| an import note's "Keep Schedule Entry — update logbook if needed", "Merge Both": only marked the note handled | `noteChoices`: "Keep 9V-NCA" / "Change to 9V-NCH", the second WRITES the flight (`applyNoteValue`, as a pick would), blocked while it is signed or locked; anything else is "Mark as Handled" |
| Share, in the flight card's hold: a no-op | `shareFlight` (`lib/utils/share-flight.ts`): the share sheet, else the clipboard; no crew names, no remarks |
| the positioning form's role, landings and approaches: shown, against the rule (the guard had wrapped nothing since the staged mount) | hidden; Off and On too, for positioning and simulators, unless they hold a time — NOW pointed at Off for a passenger |
| Summary's Day hours: the stored `dayTime`, 0:00 on entries that never had it | the block less the night, worked out |
| INIT B's RTE RSV %: always the OFP's 5.0 | the reserve against the trip, cut to a tenth as the FMS shows it (the owner's photo: 5.2 for 5.26); the OFP's own figure where its 5% is what applied |

Same pass: the inbound / next-flight lines and the deck's OUT button read in
the pilot's clock (`whereaboutsLines` / `onwardLines` take a `clock`), as does
the airport page's Local Time; a duty's figure on the FDP timeline sits on a
plate of the card's colour (`ON_BAR`); the FDP state row gives its first cell
the room of a date with an AM / PM; the wide duty tile keeps its FDP bar
(`WideDuty`: the rows under it take no more height than they need); a free-text
`SettingsRow` takes the row left of its label and ends in an ellipsis.

### The Legality Check (`lib/utils/roster/legality-check.ts`, Dec 2026)

Crewing is on the phone: "can you report at five on Saturday?" The calculator on
the FDP page (it was the Quick Check, `simulateScenario`).

| | Rule |
|---|---|
| read | the WHOLE roster the change leaves, through the pipeline's own steps (`joinGroundDuties`, `truncateActivatedStandby`, `applyAcclimatisation`, `calculateAllRestPeriods`) and `analyseDaysOff` on the timeline's blocks. It read the added day and the one after it, para 3 and the hours alone: nine days on in a row, and 110 hours of duty in 14 days that went over four days later, both came back "All Changes Legal" |
| reported | FDP (para 14), a standby over 18 hours, overlaps by the other duty's name, rest before it / before the next / wherever para 4 now asks more (with "Enough from 06:30" on its own), each hour limit on the FIRST day it goes over, days off (para 5), a document expired by then. Only what the change makes WORSE (`before`, `alreadyThere`); a stretch already over seven days it falls inside is a caution, "already so without it" — never a bare Legal |
| answered | per duty: FDP/max, Latest In, Rest Before, Rest to <the next duty>, Days On in a Row; then the closest hour limit with its day |
| asked | Type (Flight / Standby / Ground), Date, Report, Last In (never a debrief: the company's minutes are added), Sectors, Flight Time (estimated until typed), In Place Of (a duty ahead, whose day it takes unless a day was chosen) |
| clock | ONE for the form, SGT or UTC, kept on the device (`ooo:legality-clock`; first the display's); entries hold INSTANTS, and each time says what it is in the other clock, with its day where that differs |
| start | where the duty before it ended, in that clock (a layover), else SGT |
| after the first check | it answers every change at once ("and if I report at seven?") |
| another turn when you're back | sectors less than eight hours on the ground from a rostered duty are ONE duty with it (`runOn`, the calculator's own `mergeAdjacentDutyPeriods`): its first report, all the sectors against their lower maximum, "One Duty With TR536–537 · Sectors 4". It was read as a duty of its own: always "Rest before it 0:00", legal or not, and the FDP never said (27 Dec 2026). Added, it equals the FDP page's: 3,060 random cases, the verdict the same in every one |
| while a duty runs late | read off the duty as it is RUNNING (`dutiesAsRun`, the FDP page's `withRunningDuties` blocks), not its schedule; not where an IN is only missing |

`analyseDaysOff` gives the length of the whole stretch ("9 days on in a row" —
it said 8 of any), its `runs`, each finding's `excess`, and a second finding
where a 28-day caution (6–7 days off) becomes a violation, which the caution
used to hide.

### Add to Roster (from the Legality Check, 25 Dec 2026)

The owner: "which one would you like … do all three". A duty said yes to on the
phone was typed again as a duty or two flights. **Add to Roster** under the
answer (`AddToRosterPanel`; pure half `lib/utils/roster/accepted-duty.ts`, the
writes and their undo `lib/utils/add-to-roster.ts`):

| | Rule |
|---|---|
| standby, ground | one roster entry on its UTC date. The code is the company's own for those HOURS, off the roster held (`usualCode`: 06:00–18:00 is SBYC, 23:59 counts as midnight), else SBY / what the pilot types |
| a flight duty | a scheduled flight per sector, as this pilot logs one (`newFlightOn`, `lib/utils/new-flight.ts` — the logbook's Add starts there too). It leaves from where the duty before ended; every sector from where the last arrives; the return is numbered off the outbound (`returnNumber`) until typed |
| times | the first OUT and last IN are crewing's; what is between is spread evenly and SAID to be "A first guess". **Look Up Times** (on the tap only) writes the published ones, "Usual time" where that day is not out yet. With only the PLACE known the same button is **Find Flights**: the pilot's airline's flights there that leave inside the duty ("TR424 1450"), and one tap numbers the way out and back and brings the times of both (`withFlight`). A report the first OUT does not imply is kept as `reportTime` |
| the check | read again on the times as they stand in the form, its answer under them and "Not Legal" at the top. It never refuses: the pilot decides |
| in place of | the duty swapped out goes to the Bin in the same step, back on Undo; one flown, signed or locked meanwhile writes nothing |
| the next roster | brings the same standby under its own code: the report's copy takes the place of the one put on by hand — same kind, same date, overlapping hours (`isSameDutyByHand`, in `bulkUpsertScheduleEntries`) — never beside it, counted twice |

### Share Roster and the printed logbook (`/import`, 25 Dec 2026)

- **Share Roster** (`lib/utils/roster/share-roster.ts`, `ShareRoster`): the
  next 7 / 14 / 28 days as a message for home, shown before it is sent. ONE
  clock, home's, whatever the app shows; "Penang and back", "report 05:00,
  back 09:50", "In Jakarta" between two duties away, "On standby". No other
  crew, no company codes; a day nothing is known about is "Nothing rostered",
  never "Off". A standby called out is the flight it became.
- **Logbook as PDF** (`logbook-pdf.ts` on `pdf.ts`, a PDF written by hand —
  Helvetica, lines, fixed pages: no library, no font file, offline). First page
  the totals (as the Summary has them), then the entries oldest first in UTC,
  only the hour columns the book has ever used, named by its rules; every
  page's foot This Page / Brought Forward / Total to Date; the captain's
  signature drawn from its strokes; a line for the pilot's own. Whole, This
  Year or Last 12 Months — what came before the part printed is brought
  forward, hours from before this logbook too. Figures are `entrySum`'s, the
  Summary's own. Positioning is not an entry. A name or remark too
  long goes over two smaller lines, then is cut; a FIGURE is never cut.
  A character Helvetica has not (陈) prints "?".

### Leave onto a rostered day, a change of captain, a calendar month (25 Dec 2026)

Walked on the owner's roster to 1 Jan 27. Sick, childcare and urgent leave are
over thirty days of it, and the leave went on BESIDE the duty: the Flight Deck
went on counting down to it, its hours stayed in the limits, and each sector was
binned by itself.

| | Rule |
|---|---|
| New Duty | the company's codes for the type as capsules, most used first (`knownCodes`, off the roster held): nobody remembers whether sick is PSL or CSL. One tap writes code, description and, for a standby, its window. "0600L" is 22:00Z the day before: the day chosen stays the day AT HOME (`utcDateFor`), and Start / End say theirs under them ("0600 SGT · Tue, 29 Dec") |
| Leave, Day Off | **Take Off the Roster** (`lib/utils/roster/stand-down.ts`): the duties that REPORT on those home days, each with its switch, on. A trip is one thing, out and back; one that only lands on the day is not its duty; never one begun, signed or locked. Binned as the leave is saved, back on Undo |
| Aircraft, PIC, SIC picked for one sector | the duty's others still on what it replaced are offered under the row, "TR425, TR434 have Wong Seng Loong · **Change Too**" (`sector-picks.ts`, `AlsoSectorsNote`; Undo). Later ones, or earlier ones not flown; the memory of the pick is the session's, nothing stored |
| Summary › period | this month and last, this year and last, by name ("Dec 26", "2026"), beside the rolling windows: a payslip and a form go by the calendar (`calendar-period.ts`, by UTC date). A month chosen stays that month once the next begins |
| Summary › Logbook Years | each year's sectors and block; its months open under it, and a month becomes the period. Not the hours from before this logbook: they have no dates. In the shared text too |
| Logbook as PDF | a part by year, by name: "This Year" was an empty book on 1 January |

### A late duty and the one after it, a call-out, an older report (25 Dec 2026)

Walked on the owner's roster with TR520 (14 Jan 27) three hours late: legal on
its FDP, and TR248 the next morning no longer was. Nothing said so.

| | Rule |
|---|---|
| the rest after | `restToNext` (`duty-timeline.ts`): the duty's last IN, as now expected, against the NEXT report. A delay costs twice: the rest starts later, and past ten hours on duty its minimum grows (para 3(1)(c)). The Flight Deck's duty says "Next rest 1:25 short" (after an FDP past its maximum, before one that is only close); its card has **Rest After** (with when the next duty becomes legal) while on duty, and **IN for Legal Rest**, the latest, once it is short or within the hour. Not where the next duty is over 48 hours on, nor while an IN is missing |
| read everywhere | a later duty chosen on the timeline shows its rest as the running duty leaves it (`period` in `flight-dashboard.tsx`); `withRunningDuties` judges the next rest AGAIN (`restWhenReleased`), where it only moved the bar |
| when a leg lands | `expectedIn` (`flight-day.ts`): the IN, else the OUT and the flying (`flying-time.ts`; the PLANNED BLOCK where that is not known), else the schedule. A leg gone later than its whole block (three hours late, SIN–CGK) was read against its scheduled IN, now before its OUT, so "arrived" the next day: a 23:55 flight on both timelines, and a rest of 24 hours asked for |
| the legs after it | `withRunningDuties` moves them by what each leg hands on, and the end of the duty with them, as `estimateDutyIn` does; nothing off a diverted leg, nothing past a leg whose IN is only missing |
| the phone rings on standby | **Called Out** on the standby's card opens the Legality Check (`/fdp?selected=legal-check`) on TODAY, a report two hours on; Back is the Flight Deck. The standby is not "In Place Of": it stays and is cut at the report (para 6(6)) |
| an older report after a command | a sector that lists this pilot as the FO is not logged PIC because they are a captain now (`isSelfFO` in the executor) |

### A retime, and midnight UTC at eight in the morning (25 Dec 2026)

0000Z is 0800 in Singapore, so a morning departure moved by an hour changes its
UTC date. Three places did not know:

| | Rule |
|---|---|
| the form | a new Scheduled Out takes the date with it, the short way round the clock (`dateForRetime`; not off blocks, not a first schedule), and says so, as a typed OUT across midnight now does. It stood a day EARLIER, and the duty with it. The store does not: a lookup writes a schedule for the date it asked about |
| what stayed behind | `RetimeNote` under Scheduled Out (`lib/utils/retime.ts`): "Report, Scheduled In and TR537 are on the old times · **Move +2:00**", Undo. Later sectors of the duty AS IT WAS, never one flown, signed, locked or moved since. The report had stood three hours before the departure, and the FDP ran from it |
| an import | `acrossMidnight` (`reconciler.ts`, tier 4 of `matchTier`): the day before or after, same number and route, schedules within six hours, is the same leg, and its `date` is a change like its OUT. A FLOWN row prints its actual times alone, so with no schedule on both sides it is judged by when it left; with no number (the crew logbook report), by its route within three hours. `crossHydrate` pairs the two reports the same way. By date alone a retimed flight, or a red-eye off blocks after midnight and not logged yet, came in as a second copy, the first left as never logged with the pilot's changes on it. The date is not taken off an OUT the pilot logged where the report has none. The match window is a day wider each side; the DELETE scope is not |
| Date (UTC) | the day on the other clock, under it, where that is another ("Sun, 27 Dec SGT") |

### Company Rules (Settings, 24 Dec 2026)

The owner, on report and debrief: "I'd prefer it not be fixed … it can change
anytime or between companies" (`components/settings/company-rules-section.tsx`).

| | Rule |
|---|---|
| Report / Debrief | `lib/utils/roster/duty-times.ts`: minutes before the scheduled OUT and after the last IN, `duty_minutesBeforeOut` / `duty_minutesAfterIn`, then DATED changes (`duty_changes`: `{from, report, debrief}`, one field). `checkTimesOf(settings)` → `(date) => {report, debrief}`, by the flights' date: a new company's times never work last month's duties out again. "Add a Change" starts from today with the times in force |
| read by | `runFDPPipeline(…, timesOn)` → `createDutyPeriodsFromFlights` / `buildPlannedDuties`: report, debrief, FDP start, Table A entry, rest. Each `DutyPeriod` carries what it was built with (`preFlightMin` / `postFlightMin`) and every later reader takes it from there (the timeline, a duty running late, the FDP bar, a live landing's debrief). Also the standby activation, the Legality Check, the report-totals check and the flight form's muted Report. Components use `useCheckTimes()` — ONE function per settings object, which the FDP cache is keyed on |
| the regulation | under para 7(2)'s 60, or 90 for both, it is SAID in amber (`underRegulation`), never refused. A stated `FlightLog.reportTime` still comes first |
| Engine warm-up (27 Dec 2026) | `lib/briefing/warm-up.ts`, off the company manual's After Start page the owner sent ("make it editable, in case anything changes"): off over `duty_warmUpAfterMin` (2:00), "Idle or near idle at least 5 min before high power. Taxi at idle counts."; an A320ceo, always, "Last engine started at least 2 min before take-off (centre tank pumps test)." Both are REMARKS (`duty_warmUpRemark`, `duty_warmUpCeoRemark`, schema 14), edited where they are read — the brief's Aircraft card — or here; cleared, the manual's words again. The page puts no type on the five minutes, the owner takes it to be the neo's: **For** (`duty_warmUpFor`) is All A320 Family until they say neo Only. Another type has its own manual: only its time off is said. Within 15 minutes of the line it is "close to 2:00" with the remark |

### The pilot's notes, read by RUNWAY (25 Dec 2026)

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

### An airport and an aeroplane have pages of their own (25 Dec 2026)

The Airports page opened a name, a zone and coordinates; the Aircraft page a
hex address. What a pilot asks of either was on the Flight Deck, and only while
a duty went there, or in the briefing of some flight.

| | Holds |
|---|---|
| Airport (`airport-detail-panel.tsx`) | name, place and local time (ticking); METAR and TAF now (`WeatherSection`: `useAirportWeather` + `StationWeather`, a re-check icon, nothing where the source has no report); runways with their lengths; **Flown Here**; **Your Notes** (company and community); position |
| Aircraft | its details, Now, **Flown by You**, **Defects** |
| history | `lib/utils/flight-history.ts` (pure): an airport's flights are the ones that ARRIVED there, an aeroplane's are matched by `normalizeRegistration`; count, the last 12 months, landings, block, the last and the next, each opening its flight (`flight-history-rows.tsx`, whose `FlightLink` the crew card uses too) |
| notes | the briefing's own records (`note:airport:…`, `note:aircraft:…`) through ONE set of components, `components/briefing/own-notes.tsx` — keyed by the airport or aeroplane, so a draft lands on the one it was typed for |

**A report says the LOCAL clock and day** (`stationLocal`, `reportLocal`): on
Zulu, "2150Z" the day after a day off is 0550 the NEXT day at Changi, and on a
layover neither clock on the deck was the hotel's. The Report row of the duty
and flight cards, and a standby's or simulator's From / Until, carry "0550 SGT
· Sun, 27 Dec" / "0815 at ROAH · Sun, 24 Jan" — nothing where the pilot's own
clock already reads it.

**A document lists the days off before it goes** (`free-days.ts`, the currency
panel, within 90 days of its expiry): runs of days off and leave the roster
HOLDS — a month not out yet is unknown, not free.

### A session, a person, a first day (25 Dec 2026)

| Was | Is |
|---|---|
| a simulator session was a flight form with nothing taken away: From, To, Report, Scheduled Out / In, Pilot Flying and a role; its code nowhere, its type hidden behind "Aircraft · Select"; its local column a second copy of UTC, so a start set in local was stored as UTC | SESSION: Type, Date, Session (`simSessionCode`), Device (`aircraftType`), Start, End, on Singapore's clock (`HOME_ZONE`, its record names no place); any flight field it HOLDS still shows. Its name leads the header and stands on its card where a flight's number is. No camera on it or on a positioning sector |
| sessions logged on an "A318" | the report's "318" is its code for the A320 device (`simulatorDeviceType`), for sessions imported from now; the owner's older ones are theirs to change in the form |
| fifteen flights whose remarks held an early build's bookkeeping ("[TO/LDG decision recorded] 2026-06-16", "Draft from schedule: TR517"), on their way into the printed logbook, and read as the pilot's edit by every import | `pilotRemarks` (`lib/utils/remarks.ts`), wherever remarks are shown, printed, searched or judged. Nothing stored is changed: two are signed |
| a crew card's one-line "Comment" under Phone; none of 105 cards had one | **Your Notes** under Flying Together, multi-line, kept as typed. NOT on the Flight Deck: its crew card is open beside the person it is about |
| approaches logged on every flown leg and never seen again | Summary › **Approaches**: by type, in the period and in all, last flown, each opening its flights |
| a first day with no way in: "import a report" with no button, a blank Flight tile, a green tick over "Your entries match every imported report" with none imported | the logbook's empty page leads with Import; Nothing Rostered says "Import your next roster" and its card opens the page (it is the month's end too); Discrepancies says what it is for until a report is in |

### The logbook run through the app (the audit of 24 Dec 2026, second round)

The owner's own logbook and January's roster in the built app, at eleven
moments of it: a duty in progress, a turnaround, a layover, New Year in the
air, a four-sector day. What reads wrong only with real data:

| Was | Is |
|---|---|
| a leg down and not logged: "FDP exceeded" in red, all night on a layover with no signal | what the app knows is that an IN is MISSING. An hour past the landing as last estimated (a source's, the OUT and the planned block, the schedule — `unloggedLegIndex`, `UNLOGGED_AFTER_MIN`) the duty tile says **Not Logged · Log TR134's IN** in amber, its card has Open and no FDP Over or Estimated IN; the FDP page says "Not logged" for the FDP and draws no breach (`DutyBlock.unlogged`). The duty still never ends by the clock. No NOW strip on such a leg: it led with "OUT Now" twelve hours late |
| "Recent" crew, airports and aircraft led by the furthest rostered flight | what has been FLOWN (`recentlyFlownKeys`) |
| IFR filled on 312 flights and blank on 51: the switch had fallen back to its default when settings moved to the account, and nothing said so | Settings › Auto-Fill leads with **Blank in the Logbook**: a category on, or kept on some flights and blank on others, counted, with Fill and an Undo (`auto-fill-gaps.ts`; never a signed, locked or pinned one; Fill turns the switch on). IFR is the BLOCK, as the column already held. A figure a rule wrote as the whole block follows the block with its switch off (`WHOLE_FLIGHT_FIELDS`) |
| 137 PIC U/S sectors unsigned, each to be opened and signed alone | the captain signs their list in one go (Summary › Not Signed Yet › **Sign 9 Sectors**, `signFlights`): the signing screen says what it covers (`covers`), a sector already signed or locked is left, Undo takes the same signature off again |
| the return leg's Report an hour before its own Scheduled Out ("1505" where the crew reported at 0915) | "Reported for TR124" (`ReportRow`, `dutySectorsOf`) |
| the CSV export held the month's roster as blank entries | only what is logged (`isLogged`), and the row says how many unflown were left out |

### Everything stored is UTC (the owner, 25 Dec 2026)

"All date and time should uniformly be stored as UTC … report import and export
we can pre/post process the time so it stays as UTC date and time for data
integrity." Every record is; a report is converted as it is READ, a file or a
message says which clock it is in.

| | Rule |
|---|---|
| a roster duty | `ScheduleEntry.timeReference` is the type `"UTC"`: a duty in a local frame does not compile. The calculator's branches for one are gone |
| "Generated on" | the company's own clock, SINGAPORE, whatever clock the flights are in (`report-clock.ts` `COMPANY_CLOCK_OFFSET_MIN`; the owner's report of 18 Nov 26 prints 22:19, its file was made at 22:19+08:00). Read as UTC it stamped every import eight hours into the future. Stamps kept from before are 8h late: they are only ever compared with a newer report's, so they were left |
| the crew logbook report | never says which clock it is in. `logbookFrame`: what it states, else its own BLOCK times (between two zones only one reading adds up: station time), else the flights already logged (all exactly 8 hours away: the base's clock); three flights at least, else UTC. One in another clock is CONVERTED (`rowToUtc`, the date with the OUT) and the import says so |
| flown or still ahead | `isPlannedRow`: on blocks after the report was generated, to the minute. By the date alone the evening flight on a morning's report was logged as FLOWN, on its schedule |
| proof | `utc-storage.test.ts`: the same days printed in UTC, Local Base and Local Station, through both REAL parsers, store the same dates and times |
| periods | the Summary's "28 days" and "this month" are counted from the UTC date, as flights are dated; from the phone's date they were a day short each morning until 0800 |
| exports | the CSV's date column is "Date (UTC)"; the PDF says dates and times are UTC |
| not a time | a day off, leave and a document's last valid day are calendar DAYS at home, with no time to convert. `getCurrencyStatus` counts them on Singapore's calendar wherever the phone is |

### The month ahead (25 Dec 2026)

A new roster is read for the month before any one duty, and the import said only
what it had written. **Rest of December / January Roster** on Import & Export
(`lib/utils/roster/month-ahead.ts`, pure; `components/import/month-ahead.tsx`):
flying, days off with leave and standbys, layovers, early reports (0400–0659 at
home), overnight duties (through 0200–0459), first time to a place and with a
crew member, the closest limit and its day, a document's last valid day, and
what is wrong with it. Months are HOME's, by the report. What is wrong is
`rosterFindings` (`roster-findings.ts`), the ONE list the FDP page draws too;
a row goes there.

### Where a duty ends, names, and half-empty screens (25 Dec 2026)

Random rosters through the real pipeline (800 months, five phone time zones) and
random reports through the real parser (11,202 sectors in three clocks). The
reports came back exact and nothing depended on the phone's zone. What was wrong:

| | Rule |
|---|---|
| one duty or two | `DUTY_BREAK_MINUTES` (`fdp-calculator.ts`): eight hours on the ground between sectors ends a duty, as `dutyFlights`, Share Roster and Add to Roster have it. It was TEN hours debrief to report, the minimum rest, so a rest a delay had cut to 9:30, or the commander to 8:00 (para 3(2)), was never a rest: the two duties read as one of twenty hours and more, and past a day its end wrapped onto the day before. Never a day long. The owner's history has nothing between 3 and 14 hours, so no past duty moved |
| when a flight gets in | `expectedInMs` (`flight-day.ts`): IN, else OUT and the flying, else the schedule. Next Leg's date, the roster sent home, leave over a trip and how long the engines were off read the SCHEDULED IN of a leg gone late |
| a place | `placeName` (`lib/airports/place-name.ts`): the database's city is the town the field stands in — Xianyang, Duong Dong, Angeles City, "Denpasar-Bali Island". Under the codes on the Flight Deck, in Share Roster and the month ahead; searched in the logbook too. An AIRPORT is still named by the database's `name` |
| a tablet | `useOpenBeside`: a list page opens on the row most likely wanted (the document soonest gone, the latest flight, the type most flown, the favourite or most recent aeroplane, airport, captain) as the logbook and Notes do; half the screen said "Select a …". Import & Export is two columns from 56rem |
| Aircraft | a row says "Flown 8× · 23 Dec 26" where it said WTC:M, WTG:D and L2J; its page leads with Flown by You, the register entry last; no rail for one letter |
| Currencies | a document in date is unlit (dark cockpit): ten green shields stood round the amber one |
| dark greys | `--muted-foreground` clears 4.5:1 on a control too; a selected row's second line is `text-foreground/80` |
| Legality Check | its clock follows the display's until one is chosen, read as it stands: at mount, from a cold start, the settings had not loaded and it asked in UTC |

### Flight details that look wrong (`lib/utils/flight-check.ts`, 26 Dec 2026)

A stray edit had made TR553 "TR533" on a signed flight, and nothing said so (the
owner: "an algo to lookout from possible incorrect flight details will be
great"). Each check says what it is measured AGAINST, off the pilot's own
logbook, and nothing is changed but by a tap.

| | |
|---|---|
| looks at | the number (a return is the outbound plus one; the number every other flight on this route has), the route (leaves from where the last landed), the aeroplane (a registration one slip from the one flown either side; a type every other flight disagrees with), the block against the route's others, the times against the schedule and each other, PF without a takeoff or landing, one name in both seats, an approach at another airport |
| conventions | LEARNED before used: "plus one" only where this logbook's turnarounds are so numbered, "leaves from where it landed" across rests only where it always has |
| runway | an approach on "20" at an airport where three or more others are on 20L, C or R, and no other is bare (`sided`): one in the owner's 65, TR395 into Changi. The ends are a tap under it (`nameRunway`) |
| approaches | a leg flown with none logged where the legs flown round it have one (17 of the 20 nearest), or one logged as monitoring where the others have none (`approachesOutOfHabit`, 27 Dec 2026). Read off the legs AROUND it, a habit having a beginning: the owner logs them since March 2026. Never the last leg, still being finished. Nine real gaps in the owner's logbook |
| tuned on | the owner's 363 flights: ONE hit beside those, the true one. A new kind or a looser threshold is run over them before it is kept: a check that cries wolf is switched off in the head |
| says | at the top of the flight form, over the sealed rows (`FlightCheckBar`): the words, **It's Right**, and the correction where the evidence names one ("Use TR553", Undo; a signed flight asks first, a locked one is only told), and under "no approach logged" the airport's runways, one tap for the ILS (`addMissingApproach`); Discrepancies › **To Check** (the first tab; it was the third, "Notes", which is also the pilot's route notes' page), a row swiped for Right; the sidebar's count; Import & Export; the Summary's bell, each opening its flight |
| settled | "It's Right" is a resolved `detail_check` note under the check's own id (`check:<flight>:<kind>:<value>`), kept for good and on every device; the same flight is asked about again only for ANOTHER value |

### What is kept, and pages under pages (25 Dec 2026)

The owner, on all three proposals: "Yes … imagine you're a pilot you have a
better idea how far back you need things".

| | Rule |
|---|---|
| kept | `letGoOfExpired` (`lib/db/housekeeping.ts`), once a launch, after a pull that SUCCEEDED: the Bin 30 days, an accepted company figure and a handled import note 90, a briefing package 90 days from its flight or its import, and **the newest on each route for good** (`expiredBriefings`: it is what the next flight there is prepared from). Never the pilot's notes, flagged NOTAMs, an open note, a standing comparison, or a note raised once (`airport-code:`). Each window was swept only by the page that shows it, so a Bin never opened was never emptied. Said in Settings › Storage & Offline |
| a flown flight with no brief | the page is its notes: nothing to "prepare" from (`flown`, `briefing/page.tsx`) |
| Account, Discrepancies | `useParentBack`: Back goes to the page they were opened FROM (`pushedFrom` — the Summary's bell too), else the parent; Discrepancies, opened from the sidebar, keeps the drawer (`arrivedByPush`). The Discrepancies row says what is there (`discrepancyLine`); amber only for an open note |
| Notes › Coming Up | a place with nothing written only where it is flown within 14 days (`listedPlaces`); the search finds the rest. Named by `placeName` |
| a report's times on a flight with a remark | into BLANKS they are no conflict (`fillsBlank`): it waited unticked in the review and went unlogged. Over a figure that is there it is still asked, and a signed or locked flight always |

### Checked against outside sources (25 Dec 2026)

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

### The design audit's rules (Android and iOS, Dec 2026)

From the owner's "Fix the design audit" (the audit doc: 10 bugs, 16
improvements, 2 cuts). What a new surface owes:

- **A modal plays its exit.** `useExitPresence(open)` (`hooks/use-exit-presence.ts`)
  keeps it drawn for `EXIT_MS` after `open` goes false and says `closing`;
  `useLeaveThen(onClose)` is the same for a surface its PARENT unmounts
  (`{open && <TimePicker/>}`): it plays the exit, then calls `onClose`. The
  scrim is its OWN layer so it fades without fading the surface:
  `.modal-scrim-in/-out`, with `.modal-sheet-*` (a bottom sheet),
  `.modal-pop-*` (an alert) and `.modal-rise-*` (the signature screen) in
  globals.css — panel curve in, `EXIT_MS` out, a fade under reduced motion.
  Wheel sheet, app alert and signature screen use them; the stock `Dialog`
  takes the card surface, 16px corners and the same clock.
- **A bottom sheet has a grabber and closes on a downward drag** of its top
  bar (past a third, or a flick — `useDragToClose` in `wheel-sheet.tsx`). The
  wheels keep their own vertical drags.
- **A destructive alert makes CANCEL the bold answer** (iOS), and starts on it.
- **A logbook card answers a press**: the settings row's tint
  (`bg-secondary/50`) 80ms after touch-down (a scroll never flashes it), kept
  ~140ms after a quick tap so it is seen, and under a hold a 98% ease from
  150ms (`.logbook-card-press`). Written onto the DOM, never into state.
- **A lit tab is not always the page on screen**: Logbook is lit on Currencies,
  FDP and Discrepancies, Flight Deck on the Summary. A tap there GOES to it
  (`atHome`, nav-pill.tsx); only on its own page is it the repeat tap below. It
  did nothing at all until 1 Jan 2027.
- **"Home" is where the pilot wants to go.** The header tap and a repeat tap
  on the chosen tab (`TAB_RESELECT_EVENT`) go through `scrollHome`
  (`lib/utils/scroll.ts`), which sends a cancelable `scroll-home` first: the
  logbook takes it and goes to TODAY (its top is the furthest planned
  flight). A repeat tab tap on a phone closes an open detail first.
- **Back on a phone's detail overlay is also a swipe from the left edge**
  (`components/edge-swipe-back.tsx`) — an installed iOS web app has no system
  one. Android's own gesture takes that edge first.
- **11px is the floor for words and figures** (iOS 11pt, Material 11sp). Kept
  smaller on purpose: chart ticks and axis labels (FDP timeline, deck
  timeline, headroom spark, currency dots, sun timeline), the badges inside
  14–16px circles and crew initials, and the month calendar's bars and day
  numbers, whose fixed 12px lanes are the owner's compact rows.
- **The app shell clears the left and right safe areas** (`.safe-x`): an
  installed iOS web app ignores the manifest's portrait lock.
- **The flight form names itself in the bar from the first frame**
  (`useCollapsingTitle(…, "shown")`).
- **Rest has a name for each figure**: "Rest So Far · Min" (so far/whole) on
  the FDP page, "Rest Before Report" on the deck's duty card.
- **One drawer button at every width**: the header's hides while the sidebar
  is open, a phone's overlay sidebar included.
- **A switch is 28×48**, its knob stretching under a press, and taps.
- **Arranging the deck can go back** (the re-audit, 22 Dec 2026): Reset
  (`resetDeck`, the ↺ beside Add Widget) puts the default tiles and places
  back on every grid at once, with Undo; an added tile is scrolled into view;
  the resize bands are 32px with a bar grip; a menu's hints wrap instead of
  cutting (the Add Widget catalogue).
- **A figure not in force yet is not a zero**: Total Time on a flight not
  flown shows `--:--` and "Scheduled 2:05 · counted once Out and In are in";
  a deck leg with an IN and no block shows its schedule, not "0:00 hrs".
- **The window title is HELD** (`DocumentTitle` watches the head): the root
  metadata's "OOOI", streamed after a navigation, put the bare name back.
- **A pager's pages are all readable to a screen reader** ("Page 2 of 2"),
  and **a tap on its dots' row moves to the next page** (wrapping), never
  opening the tile's card (`PagerDots`' `onStep`).

### Entering things by hand (25 Dec 2026)

"Audit … from a pilot perspective, ease of use." Read off the owner's own
edits: on about half the flights OUT, OFF, ON and IN went in one at a time.

| Was | Is |
|---|---|
| a blank time's wheels started at 00:00 with OUT 0753 on the page | near its answer (`startOf`, `lib/utils/time-entry.ts`): a time tracking holds, else beside the times in (OFF a taxi after OUT, IN off the OUT and the planned block), else the schedule, else this minute on the day itself. A start only: nothing is written until it is saved |
| each time opened, wound, saved and closed on its own | **Next: Off** at the picker's foot saves this one and stays up for the next BLANK one (`nextTimeField`; Scheduled In after Scheduled Out). The sheet stays mounted: `step` seeds it again. Not a tour: with the rest in, there is no Next |
| only wheels | the grid button turns them into a KEYPAD, kept per device (`ooo:time-entry`; the wheels are the default): 0456, or 745 as it is said. A digit that cannot follow is dim (`typeDigit`), a time not entered is dashes and cannot be saved. A real keyboard types over either, Enter goes on. The pad is the app's own: the phone's keyboard covers a bottom sheet |
| a swipe's Clear took a time, a name or a remark off with nothing said | "Out cleared · Undo" (`withUndo` in the flight form), the date with it, onto the stored flight where another is open by then. The DATE has no Clear |
| **Re-sign** took the captain's signature off on the tap: a pad closed again had lost it | it stays until a new one is saved; a swipe on its row clears it, with the Undo |
| the pad opened on "Select who is signing…" | on the captain (`likelySigner`), else the instructor, never the pilot's own name while somebody else is aboard; changed at the top |
| + on Crew with a card open beside it (a tablet) started a copy of that person | `key="new"`; and it starts with the name or staff number searched for (`crewFormFromSearch`) |
| a flight worked out again where an airport is not on the device yet (a new phone's first seconds) or has no position had its logged landing written to ZERO, by the Undo, a picker or NOW on the deck | what is logged at that end stands, and its night with it (`calculateTakeoffsLandings`'s `logged`) |
| a reload with a new duty on screen opened the logbook at the far end of the roster | at now: only a selection the list HOLDS keeps it from there |

### Left unsaved, and first days (30 Dec 2026)

Walked as a pilot in a first week, not only on the owner's full logbook.

| Was | Is |
|---|---|
| a flight saves itself as it is typed, so a pilot leaves by Back; a new expiry date or a captain's changed card, which have a Save, went with it, unsaid | "Medical not saved · **Save**" (`DetailFormPanel`'s `unsaved` / `onKeep`, `showActionToast`), however it was left: Back, a tab, another row. Nothing after Cancel, a save, or a form not touched. `onKeep` writes the record and opens nothing |
| New Aircraft and New Airport, half typed, went the same way (1 Jan 2027); saved while still being looked up, an airport had its code, no name and UTC; its code changed for one nobody knows, it kept the name and position of the one before | "ZZZB not saved · Save"; Save waits for the lookup; what a lookup filled goes with its code (`filledRef`) |
| a flight, a crew card, an aeroplane, a pick for a flight or a delete that could not be WRITTEN (the phone full) told the console alone | "Couldn't save this flight" and its like, in the toast or over the form |
| "No Crew Yet" under three crew, all of them in Recent | nothing: everyone is above |
| "Select a deleted item" beside "Nothing Deleted" on a tablet | blank (`NOTHING_TO_SELECT`), and no Expand |
| "Import a report first", "Import your roster", "Search an airport's code to start" with no button | the button |
| Notes started by a code alone; "Hong Kong" was "Nothing Found" | the airports it could be (`AirportMatches`) |
| Leave's code with "SBYC" for an example; "Pick a runway" with none to pick; "1 sectors"; an airports list opening on 00AK | an example of its own kind; "Runways not loaded"; `plural`; numbered strips after Z |

### Helper words — only when necessary (the owner, 25 Dec 2026)

"You don't like that much helper words, only when necessary." Every sentence the
app can show was listed off its source and judged by one rule:

| A line stays when it is | A line goes when it |
|---|---|
| a figure, a name or a state ("Blank on 9 flights · 3 more signed or locked") | says what the label already says ("Times filled in for you" under Auto-Fill) |
| a warning, or what a tap cannot take back ("Yours can be put back for 90 days") | explains how the app works it out (the sun 6° below the horizon, 34 hours free of duty) |
| why something is missing ("Weather not counted: no forecast for your times yet") | tells the pilot how to use a control in front of them ("Tick what to take", "Swipe a session to…") |
| a format nobody could guess ("Two characters, e.g. TR, 3K") | repeats the figure beside it ("0:04 past the maximum" under "Est. IN 0:04 past max") |

- **A row that opens a section shows what it is SET TO**, never what it is for:
  Settings reads "Dark · Graphite", "CAAS · First Officer · TR", "8 of 12 on",
  "60 / 30 min" (`summary` in `settings/page.tsx`).
- A placeholder is "Add" for a note, "Optional" for a field that may stay blank,
  an example only where the FORMAT is the question.
- An empty state is its title and its button; one line under it only if it says
  the way in ("Import your reports, or add one by hand.").
- Nothing safety-related was cut to nothing: a TAF that does not cover the time,
  a SIGMET list that is the package's ("None on your route when it was issued"),
  defects "verify against the tech log", an old bulletin named as another flight's.
- A form whose status line comes and goes keeps its room once shown
  (`heldLine`, `DetailFormPanel`), now that no description stands there.

Found on the same walk: a DAY OFF is dated at home by the day it mostly is
(since `DayOff.date`, below) — on Zulu the Flight Deck read "Off 23 Dec" during
the duty of 23 Dec; and Import & Export counted comparisons whose flight is gone
("2 flights differ" over a page with none).

### The whole logbook, replayed (25 Dec 2026)

All 378 entries, the roster, 105 crew and 21 briefings put into the app, and
the duty status run at 2,242 moments of nineteen months as they stood at the
time: phase, sector, FDP maximum and rest clock right at every one, and the
Summary, Experience and the CSV agreeing to the minute. What was wrong:

| Was | Is |
|---|---|
| a Backup day (BKUP) STILL TO COME counted as a day off | not counted on until midnight at home has passed into it (`heldDatesOf`, `days-off.ts`, carried on the pipeline's result as `heldDates`); an "Available Day", "a working day with nothing planned", never was duty. What a Backup IS: "Backup is a free day" below |
| a day off dated by the middle of its 34 hours: off the 1st for a landing at 0010 on it, where the roster has the 2nd | `DayOff.date`, the day free from midnight to midnight at home. December 2026 and January 2027 match the roster date for date |
| Days Off said the one AFTER the next duty: "Off 29 Nov" on the 20th, with the 21st and 22nd off | `daysOffAt`'s `coming`: the next RUN from the pointer, "21 – 22 Nov", "until 26 Dec" once in it |
| after landing, "Complete · 29 Jul" over "Next duty in 35:20" | the state is the duty shown: Off Duty before it. On a held date, **Backup Day** |
| TR135, 0055 to 0820 at home, carried no fatigue word: para 4 reads the take-off and landing alone | "Night" / "Through the night" (`isOvernight`, the month ahead's own rule) |
| the roster sent home said "Fri, 1 Jan · Nothing rostered" of the morning they land at 0215 | "Home from 0215" |
| a frequency kept with no waypoint was put at the next boundary into its FIR (WSJC's 133.8, written first, at EGOLO beside 134.9), or under Not on This Plan; "WSJC (SG)" matched nothing; editing EGOLO took 133.8 with it | `frequencyPlan`: by the ORDER it was written in, its FIR by its four letters (`firOf`), a row of its own where no waypoint is named, the arrival's own last. `withFrequency` takes off only what the row showed |

### Said once, and folded away (25 Dec 2026)

The owner: "if you find certain areas too much info, it's okay to reduce, dedup,
declutter". Judged by the owner's own 333 flights and 105 crew cards: a row
never used is behind a `FoldRow` (`components/ui/settings-row.tsx`), a fact on a
page twice is there once.

| Was | Is |
|---|---|
| TIME: the block four times over (Total, P2, Multi-Crew, Cross-Country) on every flight | Total, Night, the role; "More Categories · Multi-Crew, Cross-Country 4:50" |
| LANDINGS: seven rows of zeros on a leg flown as PM; autolands and holds on no flight, IPC / ICC on two, a count corrected on five | Takeoffs & Landings: what it holds, and "Add or Correct" |
| Swap Crew, a row between the seats | in the section's header |
| "Counts in P1 once the PIC certifies it" on every PIC U/S leg | once, beside the choice in Settings › Logging |
| a crew card: Contact (nobody's filled), Options for one switch, and "This Is Me" on every colleague | Contact folded; Favorite in Details; This Is Me on the pilot's own card, or while no card is (`mayBeMe`) |
| the count and All Flights, two rows, on a crew card and an aeroplane | one row that opens them |
| a brief's section naming the flight over the switch that names it; F-PLN repeating the Departure and Arrival rows; the trip time twice | once |
| a NOTAM headed "FLW TWY CLSD DUE TO MAINT:" and no more | the words after the colon follow it while it is closed |
| Experience: a PIC U/S section repeating the signed hours | "90:46 signed" under PIC U/S, and Not Signed Yet straight after |
| the FDP chart's nine-item key, the roster's message, always open | Key, Preview |
| the four hour limits in Company Rules; the timezone under an airport's local time; Circadian under a card already headed EARLY | gone: the figure beside them says it |
| a simulator day twice, on the calendar, the list and the roster sent home; "SIM SIM" | `withoutLoggedSims` (`duty-runs.ts`): the logbook's own session |
| sick from a standby: "On leave" and "On standby" to the family | On leave |
| Available Day, and a Backup that has begun | "Nothing planned" at home; counted apart in the month ahead |

### Backup is a free day (25 Dec 2026)

The owner: "Backup is not standby. It is a free day that could be changed into
something else … a backup that the company have in mind ready to assign
something but will not be activated last minute to go straight to the airport."

| | Rule |
|---|---|
| type | `DutyType` "backup". Every BKUP row held was stored as a standby: read as a backup by `asRostered` (`duty-runs.ts`) in every read of the store, nothing rewritten. A DATE, never a window (`isDateOnlyDuty`), like a day off |
| looks | quiet, as an Available Day is; "Backup Day" on the Flight Deck; "Free, may change" in the roster sent home |
| para 5 | the roster is judged with it FREE. What is wrong only with it used is a caution that says so, "… if Backup is used" (`analyseDaysOff`). Ahead, it is not counted on as a day off; once begun it is one |
| something put on it | takes its place: Add to Roster and New Duty take a Backup or Available Day off with the save, said, with Undo (`isOpenDay`). A ground or training day may be saved with no hours: an Available Day could not be edited at all |

**The same flight twice** (`clashing-flight.ts`, `ClashNote` under Flight #):
one typed by hand that the roster already had counted twice in the hours and
the limits, and nothing said so. The same number from the same place that day,
or another entry over the same time (flown against flown, plan against plan: a
late leg runs into the next one's schedule), said in amber with the other one
a tap away. Not after an air return.

**The other settings, and the hours before 0800** (25 Dec 2026). Every walk had
been on the owner's own settings; on 12-hour, local, IATA and FAA, and on Zulu
between midnight and 0800 in Singapore:

| Was | Is |
|---|---|
| on Zulu the calendar's days are UTC days, and "today" was the phone's: until 0800 it lit tomorrow's square and Today went there | today on the calendar's OWN clock (`useCalendarToday`), on the logbook's and the Summary's |
| Airport Codes: IATA was read by the cards and not by the calendar, the FDP page, the flight form, the histories, Divert or Cancelled | `useAirportCode` (`code` one airport, `route` a stored "WSSS-WIII-WSSS"), one code an airport in a title, a route or a calendar bar. |
| the duty tile's bar drew a red FDP breach over "Log TR983's IN" | no estimate is drawn while an IN is missing (`FdpBar`) |
| sixteen sectors not logged crushed their own name to "N." in the currency card, and a tap did nothing | "Not Logged · from TR536 · 26 Dec · 16 ›": one opens the flight, several the logbook's list of them ("not logged" is a search) |
| "1 Feb · MEDICAL expires · Last valid day" on a phone in Tokyo | dated by the middle of its last valid day at home |

**Larger display text**: a phone zoomed for reading is ~317px wide. Every page
was walked there: Import & Export ran off the screen, Positioning was cut off
the flight form, and maxima and the registration were cut on the Flight Deck.
`max-[350px]:` is the variant for it.

### A phone turned sideways, and a stray tap (25 Dec 2026)

The app under a random hand (taps, swipes, typing, Back, turning the phone) on
the owner's logbook: no crash, no signed flight touched. What it did show:

| Was | Is |
|---|---|
| turning the phone built the open record again (a phone's overlay above the split layout's 720px became the panel): a photo being read, its check, an open time, a half-drawn signature were gone. The MCDU is photographed and a captain signs with the phone turned | the record is rendered ONCE, into a box (`useDetailHost`, a portal in `desktop-layout.tsx`), and `DetailSlot` puts the box in the panel or the overlay: a turn moves it, how far down it was read kept |
| sideways, the date and time wheels ran off the top: no Cancel, Save, Now or UTC / Local | the wheels (`data-wheels`) take the right half, the rest beside them (`WheelSheet`) |
| the signing pad was a 55px strip under the signer's fields | the signer beside the pad, ~235px of it; turned while being signed, what is drawn keeps its shape |
| the photo check had the times under the fold | photo and times side by side |
| the duty tile printed Rest Before Report over the maxima | the face keeps its own height first (`WideDuty`) |
| one tap on Type took a flown sector's hours, landings and pilot flying off, and tapping Flight again left it PM | "Type changed to Positioning · Undo", and the old type tapped again gives it all back (`entryTypeFigures`) |

`sideways:` (globals.css) is the variant for it: under 480px high and at least
600 wide. The FDP page's state row sizes its type by its own card
(`@container`), not the screen: beside the Legality Check it is a phone's width.

## Database Schema

### User Database (Dexie — `userDb`)

| Table | Purpose | Key Indexes |
|---|---|---|
| `flights` | Flight log entries | id, date, syncStatus, aircraftReg, userId |
| ↳ | Non-indexed additions need no migration: `entryType`, `isSimulator`, `simSessionCode`, `importDecisions`, `scheduleReportAt`, `logbookReportAt`, `toLdgDecidedAt`, `deletedAt` (recycle bin) | |
| `aircraft` | Aircraft records | id, registration, type, userId |
| `personnel` | Crew members | id, name, userId, crewId |
| `preferences` | User settings | key |
| `syncQueue` | Pending sync items | id, collection, timestamp |
| `syncMeta` | Sync metadata | key |
| `userSession` | Local session mirror | id |
| `scheduleEntries` | Roster schedule | id, date, dutyType |
| `currencies` | Certificate tracking | id, code, expiryDate, syncStatus |
| `discrepancies` | Comparisons + import notes (`holding`, `acceptedAt`) | id, type, resolved |
| `briefings` / `notams` / `briefingNotes` | Briefing packages, the NOTAM register, route + airport notes (`lib/briefing/`) | id, date, dep, arr / id, location / id |

`scheduleEntries` holds **non-flight duties only** — standby, ground, leave,
off. Flights live in `flights` and nowhere else. It is server-synced like every
other user collection.

### Reference Database (Dexie — `referenceDb`)

| Table | Purpose | Key Indexes |
|---|---|---|
| `airports` | Airport reference data (~10k) | icao, iata, [icao+iata] |
| `aircraftDatabase` | Unified aircraft DB (FR24 + custom + MongoDB-synced enriched) | icao24, registration |
| `aircraftTypes` | ICAO DOC 8643 type designators | designator |
| `metadata` | Version tracking for cache invalidation | key |

### MongoDB Collections (server-side)

| Collection | Purpose |
|---|---|
| `aircraftSubmissions` | User-submitted aircraft with enrichment status (pending/enriched/failed) |
| `airportSubmissions` | User-submitted airports with enrichment status |
| `sessions` | User sessions with TTL |
| `deletions` | Tombstones (TTL 30d) for propagating deletes across devices |
| `briefings`, `notams`, `briefingNotes` | Synced like every user collection (derived ids, recreatable): a parsed briefing package whole in `data`; the NOTAM register `{key, notamId, location, …, flagged, firstBriefingId, firstSeenAt, lastSeenAt}`; route / airport notes `{scope, ref, procedures, frequencies[{fir, wp, freq}], company, community, notes}` |
| `signatureRequests` | Flights sent for signature by link (`lib/signing/`): `{id, userId, tokenHash, checkHash, checkKind, pilot, signer, flightIds, signedIds, notes[{flightId, text, at}], amended[{at, signature, flights[{flightId, entry, base, changes}]}], roles, tries, createdAt, expiresAt, openedAt, signedAt, signedAs, closed, purgeAt}`; gone 90 days after it runs out (TTL on `purgeAt`) |
| `pushSubscriptions`, `alertLog`, `appSecrets` | Notifications (`lib/alerts/server.ts`): `{userId, deviceId, endpoint, keys, createdAt}`; what was told of a flight, gone a week after it (TTL on `purgeAt`); the push signing key |
| `feedback` | In-app bug / feature / tweak reports: `{userId, callsign, id, kind, area, title, details, context{route, build, userAgent, viewport, standalone, online}, writtenAt, status, createdAt, updatedAt, messages[{id, from: "pilot"\|"team", text, at, event?}], response? (legacy)}`. The pilot writes follow-ups and done / reopen; triage (`planned` / `wontfix`, replies) is written on the collection and shows in the report's conversation |
| `runways` | OurAirports' runway geometry, one document per airport: `{_id: ICAO, h: fingerprint, runways: [{id, lengthFt, widthFt, surface, lighted, ends: [{ident, lat, lon, elevFt?, headingDeg, approx?, displacedFt?}, …]}]}`; `~meta` (ETag, Last-Modified, checkedAt, loadedAt, airports, readBy, per-airport fingerprints), `~lock`, and `~listed:<ICAO>` (`{at, ends: [{ident, lengthFt}] \| null}`, what the live source lists) beside them. Refreshed weekly by a conditional GET (`lib/runways/server.ts`) |
| `weatherCache` | `{_id: "metar" \| "taf", fetchedAt, stations: {ICAO: report}}` — the whole world's current reports (the `taf` one also carries `geo: [[icao, lat, lon]]`, the TAF aerodromes' positions), replaced on demand at most every 10 minutes; `lock:<kind>` rows hold a refresh |
| `flights`, `aircraft`, `personnel`, etc. | Synced user data collections |

**Indexes:** `lib/mongodb/client.ts` runs an idempotent, best-effort
`ensureIndexes()` once per warm process after `connect()` — `{userId,id}` (unique)
and `{userId,syncedAt}` on the data collections, the `deletions` TTL/dedup/delta
indexes, and unique dedup indexes on the submission collections. Index
creation is fire-and-forget and never blocks a query; a failure (e.g. a
pre-existing duplicate blocking a unique index) is logged, not thrown.

## Critical Files

When making changes, be aware of these high-impact files:

**Core Infrastructure:**
- `app/layout.tsx` — Root layout, provider hierarchy, PWA preloaders
- `app/(app)/layout.tsx` — Authenticated app layout, responsive nav
- `lib/db/user-db.ts` — Dexie user database schema (schema changes affect migrations)
- `lib/sync/sync-service.ts` — Core sync logic (changes affect data integrity)
- `components/providers/auth-provider.tsx` — Auth context, login/logout flows
- `components/providers/sync-provider.tsx` — Sync initialization (auth-driven: (re)initializes triggers + initial sync when a user logs in, tears down on logout)
- `public/sw.js` — Service worker caching strategies
- `lib/mongodb/client.ts` — MongoDB connection pool (shared across API routes)

**Navigation & Keep-Alive:**
- `components/keep-alive-pages.tsx` — Persistent page shell (changes affect all four main pages)
- `hooks/use-page-active.tsx` — Active route context and `usePageActive` hook
- `hooks/use-detail-panel.tsx` — Detail panel provider (keep-alive route awareness)
- `components/desktop-layout.tsx` — Responsive app shell (sidebar + detail panel)
- `components/nav-pill.tsx` — The pill↔sidebar morph, the nav highlight's slide, and hold-and-slide
- `components/tab-slide-sheet.tsx` — the sheet's carousel while a finger slides along the tab bar
- `components/nav-glyph.tsx` — the nav's icons (outlined / filled) and their motions (`playNavGlyph`)
- `lib/layout/panel-widths.ts` — the one panel-width budget (single/dual month, detail minimum, split minimum)

**Edge-to-edge shell & chrome** (one number each — changing one moves every panel):
- `app/globals.css` — `--chrome-top` / `--chrome-bottom` (scroller offsets),
  `--nav-bottom-offset` (where the nav rests), `--content-bottom-inset` (what
  content owes the home indicator), `--panel-gutter` (the shared horizontal
  gutter), and the `html, body` shell itself (clipped, `100dvh` in a tab /
  `100vh` installed)
- `components/ui/chrome-overlays.tsx` — `ChromeBand` + `SheetCorners`, the one header
  treatment (a solid band over a rounded page sheet)
- `components/ui/scroll-indicator.tsx` — the inset scroll indicator (fixed thumb
  in `document.body`, sticky marker as the rubber-band sensor)
- `components/bottom-edge-blur.tsx` — the home-indicator darkening fade

**Raised surfaces (no glass):**
- `components/ui/surface.tsx` — `Surface`, the ONE raised surface: the nav bar
  and sidebar (both morphs), the calendar panel (inlined in `LogbookCalendar`'s
  `panel` mode), the Settings › Navigation preview, the login card. Solid
  `--on-surface` (derived from `--card`), a contact shadow with a hairline
  (`--surface-shadow`), the corner a prop. No `backdrop-filter`, no rim, no
  press bloom.
- **The glass is GONE** (the owner, Dec 2026: "I want total removal of glass
  component … remove all glass surface and component"): `GlassContainer`, its
  five backdrop-filters, the conic specular rim, the press spotlight and
  ripple, `overBlur` / `quiet`, the drag lens's refraction, the header's
  `ChromeFade` blur. What painted ON the glass is now `--on-surface-*`
  (`--on-surface-fill`, `-accent`, `-active`, `-active-fg`, … — the same
  mixes, renamed), and the selected-thing fill is `--on-surface-active`.
- The header is the solid `ChromeBand` and the page a rounded sheet — see
  "Chrome Overlays".

**Dashboard (two pages — `/` the Flight Deck, `/summary`):**
- `hooks/use-dashboard-view.ts` — which page is showing; a module store, persisted, hydrated in `subscribe`
- `components/dashboard/flight-dashboard.tsx` — page 1: the flight page's model and tiles; `flight/` holds the widget + sheet, faces, details, weather and the instruments
- `lib/utils/dashboard/pilot-status.ts` — the annunciator, the governing constraint and the NEXT ACTION
- `lib/utils/dashboard/duty-status.ts` — duty phase + the per-duty FDP maximum (read, never invented)
- `lib/utils/dashboard/legality.ts` — the requirement model (currency vs limits); the verdict is the worst requirement
- `components/experience/experience-summary.tsx` — page 2: the Summary's blocks, one column
- `lib/utils/experience.ts` — every figure of it, in the period and in all
- `lib/utils/dashboard-aggregate.ts` — the 90-day recency, a flight's type and engine class

**Report Import:**
- `lib/utils/roster/reconciler.ts` — classification + the global match assignment
- `lib/utils/roster/match-assign.ts` — cost-ranked pairing shared with cross-hydrate
- `lib/utils/roster/flight-window.ts` — the MATCH window (widened by the sectors) vs the report's stated range (which still bounds deletion)
- `lib/utils/roster/classification.ts` — SAFE / CRITICAL / `TRACKED_FIELDS`
- `lib/utils/roster/executor.ts` — applies a confirmed plan (flights, sims, aircraft, discrepancies)
- `lib/utils/roster/import-decisions.ts` — decision memory, on the shared window
- `lib/utils/roster/report-tracking.ts` — per-source "generated on" watermarks
- `lib/utils/roster/sim-sessions.ts` — structural simulator recognition/dedup
- `lib/utils/parsers/cross-hydrate.ts` — merge a logbook plan with a schedule plan
- `components/import/import-review-modal-v2.tsx` — the consent surface
- `lib/utils/parsers/logten/` — the LogTen Pro migration: `header-map.ts` (name-addressed columns), `values.ts` (non-throwing coercion), `time-reference.ts` (UTC-vs-local detection + the date-shifting conversion), `flights.ts` / `aircraft.ts` / `address-book.ts`, `executor.ts`
- `components/import/logten-review-dialog.tsx` — the migration's consent surface, including the UTC/Local switch
- `lib/utils/parsers/shared/csv-split.ts` — `sniffDelimiter` + `splitDelimitedLine` (eCrew is comma, LogTen is tab)
- `lib/utils/history-markers.ts` — which overlay owns the top history marker, so a deferred release can't pop another dialog's entry
- `lib/db/stores/reference/aircraft.store.ts` — `matchRegistrationKeys` (dashless↔dashed key matching) + the `deletedAt` filter every lookup owes
- `components/flight-card-body.tsx` — the one flight-card definition
- `lib/utils/retention.ts` — the single 90-day undo window (decisions, accepted comparisons, recycle bin)
- `lib/utils/flight-sort.ts` — the one list order (date, out time, departure, id)
- `lib/db/stores/user/flights.store.ts` — soft delete / restore / purge + `isLiveFlight`

**Flight card gestures:**
- `components/flight-quick-actions.tsx` — the flight card's extra actions (Next
  / Return / Repeat / Share / Lock) and the button they are drawn on
  (`QUICK_ACTION_ITEMS`, `ACTION_TILE_PX`, `actionTileClass`,
  `ACTION_LABEL_CLASS`). They live in ONE place: the context preview's action
  row (below).

  **The `…` cascade that repeated them out of the swipe panel is GONE** (design
  audit, the owner's call, Dec 2026: "Both cuts"). It made four gestures on one
  card and two menus for one action set; on iOS (Mail, Messages) and in
  Material a swipe holds one to three DIRECT actions and a long press holds
  everything else. So the swipe LEFT is Delete only, the swipe RIGHT is
  Briefing, and the hold is the one home of the rest. With it went its reopen
  guard, its capture-phase swallow, its portal and the swipe action's
  `keepOpen`. Do not bring a second menu back into the swipe panel.

  Each action is a 64px CIRCLE on the action surface (`.control-surface
  .control-surface-float`, see "The Action Surface") carrying its icon over a
  `text-xs` word — the SWIPE PANEL's own button, not a shape of its own. One
  word each, and the icons are **aeroplanes distinguished by ATTITUDE** (three
  identical planes distinguished nothing; a relational set was tried too):

  | | Icon | Reads as |
  |---|---|---|
  | Next | `PlaneTakeoff` — nose up, leaving | the onward departure |
  | Return | `PlaneLanding` — nose down, coming back | the reverse leg |
  | Repeat | `Plane` — level, unqualified | another one like this |

  That last one is **"Repeat", never "Copy"** — copy reads as putting something
  on the clipboard, and what actually happens is that a whole new flight is
  created.

  While the preview is open the rows are made UNTOUCHABLE
  (`lib/utils/menu-lock.ts`): `SwipeableCard` sets `pointer-events: none` on
  its root and passes `drag={false}`, so nothing behind can be dragged,
  focused or activated, and a touch that misses the row still scrolls the list
  behind it natively. A `useSyncExternalStore` module store carries the flag,
  so the cards get it in the same commit the menu opens.
- `components/flight-context-preview.tsx` — the PRESS-AND-HOLD context
  preview. A hold lifts one row out of the list, shows the detail the compact
  card has no room for (the four OOOI times, block, flight, night, reg, and
  remarks if there are any) and puts the same action set in a row beneath it.

  It is a LOOK: you are scanning the list, you want to know more about one row
  without leaving your place, and a hold is the gesture that has always meant
  "tell me about this". Since Dec 2026 it is also the ONE home of the card's
  actions beyond Delete and Briefing (the `…` cascade went, above). While the
  hold runs the card shows its pressed tint at 80ms and eases toward 98% from
  150ms (`.logbook-card-press[data-holding]`), so the preview does not arrive
  as a surprise; the scale clears the moment the preview opens over it.

  Its scrim dismisses only a tap that STARTED on it (`scrimPressRef`): the
  finger lifting off the hold is the same gesture, and an engine may still
  turn that release into a click — which lands on the scrim, since the card
  has moved out from under the finger — so the preview closed the moment it
  was let go.

  Its positioning wrapper is `pointer-events-none` with the card and the action
  row taking pointers back. The wrapper spans nearly the whole screen so the
  card can be centred, and with pointers on it swallowed almost every tap meant
  for the scrim — on a phone, where hardly any scrim is left uncovered, that
  meant the preview could not be dismissed at all.

  **It GROWS OUT OF the row you held, and goes back into it — by TRAVEL and
  a CLIP, never a scale** (Nov 2026, after the FLIP below was rejected through
  several rounds as not natural). The whole card — compact body, signature,
  the detail grid — is laid out ONCE, at its resting size, from the first
  frame, `position: fixed` on the held row's box. Two things animate: its
  POSITION (`x`/`y`, from the row to the middle of the screen with its action
  row under it) and a CLIP, `inset(0 0 calc(100% - <row height>px) 0 round
  <the row's corners>)` → `inset(0 0 calc(0% - 0px) 0 round 16px)`, that starts as exactly
  the row and opens downward over the detail. So the first frame IS the row,
  and nothing is ever scaled — the header menus' technique (a clip from the
  control's own shape), which the owner judged right. ONE tween for both
  (`OPEN` the panel curve at 240ms, `CLOSE` the 180ms exit — the motion
  rules; it was a spring, 0.42s with a little bounce). The card's height is
  read by a ResizeObserver; until it lands the card sits on the row, clipped
  to it, so there is no blank frame. The detail rises in a beat behind the
  clip's edge on the open and STAYS while the clip closes over it — fading it
  first left an empty box collapsing. The lift is a sibling shadow outside the
  clip, arriving once the card is mostly open; the actions sit under the
  card's RESTING place and pop in there, leaving at once on the close. The
  overlay unmounts on the card's own `onAnimationComplete` (a timer is only
  the safety net).

  **It keeps the ROW's width, on a tablet too** — it travels to the centre of
  the screen at that width. Widening meant laying the compact body out wider
  than the row, which a clip from the row cuts off at the arrival time.

  **What it replaced, and why** (so it is not rebuilt): a framer `layout`
  projection (a FLIP) — the card laid out collapsed on one commit and expanded
  on the next, the difference animated as a SCALE with every block
  counter-scaled. Filmed frame by frame, its close faded the detail at once
  and left a large empty box being squashed while the compact body slid inside
  it on its own correction, and its open stretched the border and corners
  before the radius correction caught up. A FLIP grows a box by scaling it;
  a card that keeps its size and is revealed has nothing to distort.

  The hold that drives it is the one that was removed from the ACTIONS menu,
  and it keeps every hard-won guard: it cancels on any movement past
  `HOLD_SLOP` so it never fires on a scroll or the start of a swipe, and when
  it fires it dispatches a synthetic `pointercancel` on `window` so framer
  cannot carry a half-started drag into the overlay (that was the ghost swipe).
  The same `menu-lock` applies, so nothing behind the scrim is a hit-test
  target.

  **A press on one of the row's CONTROLS is not a press on the row.** The
  pointer hooks are on `SwipeableCard`'s OUTER container, so the swipe panel's
  buttons are inside them — and a thumb resting on Delete or Briefing for the
  450ms this hold takes is an ordinary tap, not a long press. The hold bails
  when the press begins on a `button`/`a`/`input`/`textarea` or inside
  `[data-swipe-actions]`.
- `lib/utils/derive-flight.ts` — what a derived flight carries. Everything that does not change between two legs (aircraft, crew, role) and NOTHING that is a record of a specific flight having happened (OOOI, takeoffs/landings, signature, lock, import + sync stamps) — copying those forward would fabricate a logbook entry.
- `components/signature-dialog.tsx` — signing, full screen. Orientation-agnostic by construction: the surface fills what is left after the chrome, and the strokes are normalised to their own bounding box, so a signature drawn in landscape renders identically in portrait.

  **"Full screen" means the CONTENT REGION, not `inset-0`.** On a phone those
  are the same thing — the dialog sits above the bottom nav, so covering the
  viewport is right. On a tablet they are not: the sidebar and the nav pill
  draw above it, so `inset-0` put the signing surface *behind* them and the top
  of it was unreachable. It takes the main panel plus the detail panel instead:
  `top: --chrome-top` / `bottom: --chrome-bottom` (the same clearance every
  scroller gets — and `--chrome-bottom` is already tier-aware, collapsing to
  the home-indicator inset at ≥1120 where the nav pill is at the top), `left`
  stepped across by `SIDEBAR_WIDTH_PX` **only while the sidebar is actually
  PUSHING** (below 1120 it is an overlay floating over full-width panels, so
  the content region has not moved), and the panel gutter either side. The
  `left` transition matches `PushSidebar`'s, so it travels with the content
  rather than snapping across after it. Measured at 1180: sidebar closed
  `left 12 … right 1168, top 52`; open `left 211` (199 + the 12px gutter).
- `lib/utils/virtual-scroll.ts` — `scrollToIndexSettled`. A dynamically-measured list needs the scroll re-issued until the arriving rows have measured, and convergence has to be read off the ELEMENT's `scrollTop` (`virtualizer.scrollOffset` is written by the scroll listener, so it always looks unchanged in the same tick).

**Swipe & Forms:**
- `components/swipeable-card.tsx` — The single swipe-to-reveal primitive (framer-motion). Used by all lists, the flight form rows, and the crew/aircraft detail rows.
- `components/ui/form-section.tsx` — Shared grouped section card + header.
- `components/ui/settings-row.tsx` — Shared `SettingsRow`/`ToggleRow`/`ReadOnlyRow` (inset divider, blended inline inputs, swipe-to-clear).
- `hooks/use-crew-form.tsx` + `components/crew-form-body.tsx` — Shared crew form state + body (crew detail panel and `[id]` page are thin wrappers).
- `app/globals.css` — `.row-divider` inset divider rules, `[data-swipe-active]` morph rules, and `[data-swipe-row] input` pointer-events rule (changing these affects every swipe row).

**Reference Data System:**
- `lib/db/reference-db.ts` — Dexie reference database schema (airports, aircraft, types)
- `lib/db/stores/reference/aircraft.store.ts` — unified aircraft reference store (FR24 + custom + MongoDB-synced; no CDN download)
- `lib/db/stores/reference/airports.store.ts` — Airport reference data, favorites, timezone utilities
- `lib/db/stores/reference/aircraft-types.store.ts` — ICAO DOC 8643 type designator lookup
- `lib/submissions/submit.ts` — Client→server submission, kept until sent, with flight reconciliation
- `lib/utils/aircraft-type-utils.ts` — ICAO type code parsing (description → category/engines)
- `components/aircraft-new-form.tsx` — Aircraft creation form with FR24 auto-populate
- `components/airport-new-form.tsx` — Airport creation form with FR24 auto-populate
- `lib/utils/string.ts` — `normalizeRegistration` canonical registration key (shared client/server)

## Things to Avoid

- Do not put the OCR files back in the service worker's install, or fetch them for a signed-out visitor or on a metered network unasked — `mayFetchOfflineOcr` decides, and Settings › Storage & Offline is the pilot's own download (Muse audit, Dec 2026)
- Do not rename the caches without carrying the old ones over (`adoptOldCaches`) — a rename that drops them re-downloads every installed app's 27MB of OCR files
- Do not prefix a report's bare flight number with a fixed airline — `importedFlightNumber` with the pilot's airline (`resolvePilotAirline`: Settings › Logging, else the crew card's company); `REPORT_FORMAT_AIRLINE` stands in only when neither names one
- Do not stop a save over the four times' order — `checkOooi` SAYS what looks wrong ("+1", "Before Off · check", a block over 20 hours) and the record stays the pilot's
- Do not load Inter from Google again, or through `next/font` (it renames the family that canvas measurement names) — it is `public/fonts/inter/` and `@font-face` in globals.css
- Do not mount the sync engine (`SyncProvider`) or the OCR preloader at the root again — they are the signed-in `(app)` layout's, so the sign-in page does not load them
- Do not let `register/complete-totp` (an account with the authenticator app alone, for a device with no passkey — the owner, Dec 2026) read the user id, callsign or secret from the client, consume its challenge before the code is right, or skip storing the accepted time-step as `lastTotpCounter` — it is held to the same bar as the callsign-and-code sign-in, no lower
- Do not let the Flight Deck's NOW buttons (`OooiNow` in `faces.tsx`, the rules in `lib/utils/oooi-now.ts`, the write in `hooks/use-stamp-now.ts`) write over a time already in, onto a signed or locked flight or a simulator, or without its Undo — a filled time is corrected in the form. They show on the CURRENT leg of the duty in progress only, write the UTC minute, re-read the flight at the tap, and work out its block and night again (`recalculateStoredFlight`) (the owner, Dec 2026)
- Do not take an API route as working because it answers 200: ask the BUILT app, and a preview after it, for an answer known beforehand (`/api/timezone?lat=1.36&lng=103.99` is Asia/Singapore)
- Do not choose the row a tablet opens on before everything the choice is made from has been read (Notes opened on a kept place, not the next one flown)
- Do not move the lookup door (`/api/lookup`, `/api/lookup-test`) off the Edge runtime because the build calls it deprecated — the live flight source refuses the same calls from Node. When Edge goes, the door needs another home first
- Do not introduce Turbopack — the project explicitly uses Webpack due to OCR/ONNX compatibility
- Do not add a second test framework — Vitest is the one in use, for the logic (`pnpm test`, next to its subject) and for the browser (`pnpm test:e2e`, `playwright` as a library, never its runner)
- Do not modify the Dexie schema without considering IndexedDB migration implications
- Do not change sync conflict resolution strategy without understanding the tombstone system
- Do not gate `SyncProvider`'s init on a one-shot `getUserSession()` check at mount — drive it off `useAuth().user` so a login *after* mount (cold-open-logged-out, or logout→login) still initializes triggers and runs the initial sync
- Do not re-fork the per-collection delete/upsert dispatch into switch/if-else chains — extend the single `COLLECTION_HANDLERS` registry in `sync-service.ts` instead
- Do not advance the sync watermark from the client clock — `lastSyncTime` must come from the server-returned `serverNow`, and only after a clean drain (or an `upToDate`)
- Do not gate a sync trigger on the local queue being non-empty — a sync is a PULL as much as a push, and gating it is what made other devices' edits arrive only at login
- Do not store `knownSeq` from anything but a COMPLETE pull's `headSeq`, and do not read the head AFTER the pull's queries — either lets the cheap poll answer `upToDate` past a change the device never received
- Do not reserve seqs outside the transaction that writes them — the counter would show a seq whose row is not readable yet, and the poll can record a head past it
- Do not declare a REQUIRED field (a switch, a count, a list, a time) as `null` or `opt(...)` in `lib/sync/schema.ts`, and do not declare an optional fact as bare `null` — the declaration IS the type rule. A switch that can be `null` is three states where the pilot means two
- Do not write a synced document except through `canonicalizeDocument` — a raw `$set`/`insertOne` is how the collections ended up with records of different shapes. Add a field to the field table in `lib/sync/schema.ts` (the compiler insists), and bump `SYNC_SCHEMA_VERSION` when existing documents need rewriting
- Do not treat an un-versioned push as complete — it may come from an older build that doesn't know a newer field; it is MERGED, only a client declaring the current schema REPLACES
- Do not build a client normalizer from an explicit field list — spread the server record first. The crew normalizer was a list without `deletedAt`, so binned crew came back on every other device
- Do not apply pulled records one at a time — `applyServerChanges` does one transaction, one `bulkGet` and one `bulkPut` per collection. The per-record double lookup + put was most of a first sync's cost
- Do not raise the "syncing" status or fire `onDataChanged` for a poll that found nothing — it runs every 30s while the app is open
- Do not empty a table before what replaces it has arrived, compare a report with a logbook that is not whole (`hasWholeLogbook`), or show an empty state while one is still downloading
- Do not drop what a pilot added by hand because it could not be sent (`addWaiting`), or star an airport on the row alone (`toggleAirportFavorite`)
- Do not send again, whole, a request the link could not carry in time — `SyncPace`; and do not raise "syncing" for a try at a server that did not answer the last one (`outOfReach`)
- Do not say a thing was "not found" where nothing could be asked, keep the pilot from typing it in while a lookup runs out its time (`lookupPatience`), or store UTC for a timezone nobody answered for (`zoneAt`)
- Do not call `fetch` bare for something the pilot tapped and is watching — `askServer`; a network can take a request and never answer it
- Do not delete a record on the server before its tombstone is written (`/api/sync/bulk`) — that order prevents deleted records resurrecting on other devices
- Do not write or delete a synced record by `{ userId, id }` "first match" — pick the stored copy with `newestCopies` and replace it by `_id`, and purge with `deleteMany`. Until the unique index exists a record can have two copies, and first-match updated the stale one and left a purged record standing
- Do not make `entryType`/`isSimulator` REQUIRED in the flight field table. The table's default is applied BEFORE `NORMALIZE`, so a required `entryType` would stamp "flight" on an old build's `isSimulator: true` row and turn a simulator into a flight; they are `opt` so the normalizer can still see the legacy flag
- Do not write synced documents by hand with EJSON `$numberLong` values — the engine stores numbers as BSON double, and a long is one more spelling of the same field. An admin correction must also take a fresh seq per record (reserved from `counters`), stamp `fieldVersions`, and bump the counter once more at the end, or no device ever pulls it
- Do not ship a `role="dialog"` without `useDialogFocus` (or Radix's own focus scope) — `aria-modal` hides the page from assistive tech but moves no focus; and do not fake the modality with `inert` on the app, which restyles every kept-alive page
- Do not issue a session from a passkey route without calling `verifyAuthenticationResponse` — a `credential.id` lookup is not proof of possession (credential IDs aren't secret). Same for `register/complete`/`add-passkey`: bind the attestation to the server-issued challenge (`webauthn.create` + matching challenge)
- Do not trust client-supplied `userId`/`callsign`/`totpSecret` in `register/complete` — read them from the consumed server-issued challenge doc
- Do not re-tighten the WebAuthn counter check to always-strict — synced/platform passkeys report `signCount 0` forever; only enforce strict increase when a counter is in use (either side non-zero)
- Do not accept a TOTP code without the `auth.lastTotpCounter` replay check, and keep the OTP comparison constant-time (`verifyTOTPWithCounter`)
- Do not verify a TOTP code with a bare `verifyTOTP` — that wrapper is GONE. It called `verifyTOTPWithCounter` and threw the counter away, which is the replay-protection signal, so an unused export sitting next to the correct one was a footgun with the more obvious name. `verifyTOTPWithCounter` is the only entry point
- Do not reintroduce per-file registration normalizers — use the canonical `normalizeRegistration` in `lib/utils/string.ts` on both client and server
- Do not resolve an IATA code without the flight's DATE where one is known — a code can move between airports (`IATA_REASSIGNMENTS`; VTZ went from VOVZ to VOVI on 17 Aug 2026), and the undated lookup took whichever row came first. Pass the instant to `getAirportByIata`, or pick from the enrichment map with `pickAirportAt`; resolve a stored flight by its ICAO first. And never correct a SIGNED or LOCKED flight's airport automatically — note it in Discrepancies
- Do not take a UTC offset at "now" for a flight — `getAirportTimeInfo(tz, at)` at the flight's instant. A whole-career import read with today's offset is an hour out on every flight in the other half of the year
- Do not tie the Flight Deck timeline's height to the deck's WIDTH: `deckMetrics` reads it off the height alone (rows of about `TIMELINE_ROW_PX`, 58), and only the tiles' rows follow the columns. As one of the tiles' rows it followed the columns' rounding, so dragging the iPad's split made it taller, shorter, taller, and an open card under it the other way (the owner's recording, 22 Dec 2026)
- Do not decide how many legs the flights CARD sets side by side from the screen (`useIsDesktop`): the deck's side of the iPad split can be narrowed under it. `useCardLegsPerPage` reads the card's own measured width (two from `TWO_LEGS_MIN_PX`, 480), and the dots read the same
- Do not read whether a leg has LANDED off the stored flights on the Flight Deck: a flight with held tracked times has landed. `usePilotStatus`'s arrivals go through `withProvisionalTimes`, as the timeline and the FDP do — read off the record, a duty flown hours ago ran on as "on duty, FDP over" (the owner's recording, 22 Dec 2026)
- Do not write a tracked time into a flight's OUT / OFF / ON / IN by itself — `trackedTimesPatch` holds them in `trackedTimes` only, for an arrived flight whose ends match; they become the flight's own on the pilot's Confirm, a checked photo read, or their own times. Do not lay them in anywhere but the Flight Deck and the FDP (`useDeckFlights`) — the logbook, totals, exports and currencies read the record as logged. And do not name the source in the UI ("Tracked · not confirmed", "Tracked · check", "TRK")
- Do not ask the flight record without the departure's LOCAL date and, where known, its origin — a number flying two legs that day answers a list, and the UTC date of a red-eye is the wrong day. And do not write its OUT / IN as recorded: its arrival "at gate" time is the landing where an airport has no gate times (`flightViewTimes` marks both `derived`)
- Do not read the last flight on an aeroplane's list as the one that brings it to us, or its engines as off since, without `standingOf`: the list holds a flight only once it is going
- Do not say as KNOWN a flight is our onward but where a record names OURS (number, origin, local date) as its inbound (`isOnwardOf`) or the aeroplane's own list has it; off the gate, or the paired return, it is expected and says so (`onwardExpected`), and never against an aeroplane something else names (`atGate` is said, not lit). Do not scan the departures board for it on every leg: only the duty's last leg asks `onward=1`
- Do not let the flight record's Worker route become a passthrough — `/flight/view` builds its one URL from a validated number, date and origin
- Do not take the flight-tracking page's gate times as recorded — its OUT is the take-off less 30 minutes and its "actual" gate departure the take-off copied; they are written only as ESTIMATES (`derived`, `trackedTimes.estimated`), and a recorded time from the status page always beats them (`mergeFlightTimes`). And do not ask its history permalinks: they answer a script challenge
- Do not ask aviationweather.gov per station, on a timer, or from the browser — weather is the two cache files, pulled on demand by the one request that wins the lock, into one snapshot per kind (`lib/weather/server.ts`). Read a snapshot by projection, never whole; and do not move it to a free Worker (10ms of CPU) or a free-plan cron (daily)
- Do not re-add a bulk CDN aircraft download — the aircraft DB is populated from FR24, custom entries, and the MongoDB enriched pool only
- Do not remove `"use client"` directives — server/client boundary is intentionally designed
- Do not commit `.env` files or MongoDB credentials
- Do not use `npm install` or `npm add` — always use `pnpm` to keep `pnpm-lock.yaml` in sync (Vercel uses frozen-lockfile)
- Do not expose FR24 as the data source in UI — the user explicitly requires online lookups to be transparent (no "Online Results" labels, no Globe icons, no "FlightRadar24" branding)
- Do not add hexdb.io fallback for aircraft lookup — if FR24 fails, manual entry is the only option
- Do not call FR24 from the app except through the gateway Worker (`callFr24Worker` from an Edge route, `lookupFromEdge` from a Node one, `lib/lookup/client.ts` in the browser), and do not let an airport with a BLANK timezone reach the client — the Worker's position-only tiers return `""`, `lookupAirportOnline` / `deriveTimezone` derive the zone from the coordinates, and the client would otherwise store it as UTC. And run every route that calls the Worker on the EDGE runtime: FR24 scores the Worker's caller, and challenges the Node runtime's calls on every endpoint. A route that needs MongoDB keeps that in a separate Node route, as the shared pool (`/api/lookup/pool/*`) does. And do not add an online-lookup route outside `/api/lookup`, or fetch one by hand: a Worker route goes in `LOOKUP_ROUTES` and `LookupRoutes`, one that combines several in `lib/lookup/composite.ts`, and every caller uses `lookup.*` Never hand the Worker's secret to a browser, never expose its `/raw` (an FR24 passthrough) through the app, and expose `/probe` only through `/api/lookup-test` — which stays off in production unless `LOOKUP_TEST_ROUTE=1` is set there on purpose. Both doors answer through `lib/lookup/door.ts`; do not give the test door routing of its own
- Do not bypass `recalculateFlightFields()` `manualOverrides` — users' manually entered field values must never be overwritten by enrichment
- Do not let a hidden keep-alive page recompute on a data change — read data through the hooks that hold it (`useHeldWhileHidden`), and add a new list hook the same way. And never default SWR's `data` to a fresh `[]` per render: it breaks every downstream memo, and under the hold it loops
- Do not put the active route back into context as a plain value, and do not render a keep-alive page's element inline in the stack — either one re-renders all six retained pages on every tab switch. The route is a store whose SNAPSHOT is the per-page boolean (`useSyncExternalStore`), and each page is `memo`ized on its route key
- Do not add pages to `PERSISTENT_PAGES` in `keep-alive-pages.tsx` without considering memory impact — only heavy virtualized pages should be persistent
- Do not use `display:none` for hiding keep-alive pages — `visibility:hidden` is required to preserve scroll positions and virtualizer measurements
- Do not re-add swipe "full-swipe to auto-trigger the primary action" to `SwipeableCard` — it was intentionally removed; actions fire only on button tap
- Do not add a delete path without `showUndoToast` after it — the toast is how a one-tap delete tells the user it happened and how to take it back. It runs AFTER the soft delete; it is never a gate in front of one
- Do not put a confirmation in front of a delete — not a dialog, not a hold, not an armed countdown. Deleting is one tap and `Recently Deleted` is the undo (30 days). "Sign out of all devices", which genuinely has no undo, asks once through `appConfirm`; there is no timed confirm anywhere in the app (the countdown machinery was removed, Dec 2026)
- Always pass a **data-derived `id`** to a `SwipeableCard` in a virtualised list — the `useId()` fallback changes when the list recycles the row
- Do not move the sidebar's gravity blob back into a non-scrolling overlay translated from a scroll listener — that is a main-thread reaction to a scroll that already happened, so the blob trails the items by a frame. It belongs inside the scroller, where it moves on the compositor; the top band is masked anyway, so there is no overshoot clipping to protect it from
- Do not give the morph different open and close leads — one `MORPH_LEAD` keeps the two directions exact mirrors, which is what makes the top pill and the bottom pill read as the same animation
- Do not put a `backdrop-filter` back into the sidebar backdrop, the modal backdrop, or a blur back into the header band. Progressive BLUR is a chain of full-viewport readbacks that re-rasterise whenever the backdrop or the geometry changes — under the sidebar that is every frame of the morph, and under a header it is every scroll frame. All three are progressive DARKENING now (`SIDEBAR_BACKDROP_RAMP`, `--modal-scrim-core`, and `ChromeFade`'s single 1.8px layer under its veil), which is one paint and a composited opacity
- Do not put `width: auto` back on the nav pill — `width` animates alongside `left`/`transform`, and CSS can't interpolate to `auto`, so it snaps on the morph's first frame and the pill resizes before it moves. Keep the measured px endpoint from `usePillWidth` (measured only while settled as a pill, in a ResizeObserver callback)
- Do not open a page per tab crossed while sliding along the bar, or snap its held highlight tab to tab — the LENS follows the finger while the origin tab keeps its capsule (icon unfilled), a tap crossfades from the press, and nothing in the bar slides between tabs (`BarHighlight`); the sheet starts at the origin page's sheet top and fades the titles; the sheet is the carousel (`TabSlideSheet`), the chosen tab opens on release under that sheet, and `heldIndex` keeps the highlight off the tab being left until the route arrives. And draw a nav icon through `NavGlyph` (outline / filled by `--sel`, moved by `playNavGlyph`), never a bare Lucide icon in the bar or the sidebar
- Do not start the tab highlight's change in a passive effect, or only once the route has committed — it starts on the PRESS (`BarHighlight.press`), and a route change with no press in a layout effect
- Do not animate a nav icon with framer controls or a spring — `playNavGlyph` (WAAPI keyframes on `data-a` parts)
- Do not restore a page's scroll once at mount and give up — the page may not be tall enough yet (its content, or the title's room to dock); `useScrollRestoration` lends the title room and re-applies the position as the page grows (`keepRestoring`) until it lands or the pilot touches the page
- Do not put a spring or a shape back on the nav highlight — the bar's crossfades and its lens follows the finger (`BarHighlight`), the sidebar's is placed instantly; the stretch-and-squash soft body read as springy on device. And do not move it with a Framer/JS spring: a main-thread tick hitches when a heavy page mounts. For the nav morph, keep the overlapping per-property delays (`morphTransition`) with the **asymmetric** open/close leads (closing collapses height almost fully before it moves — do not make it symmetric or simultaneous), and keep the phase advancing on **both** the fallback timer **and** the *delayed* property's `transitionEnd` (keyed to `propertyName` so the delayed group is never cut). The **pill** content stays hidden until settled (it squishes mid-morph), but the **sidebar** content is intentionally visible + interactive for the whole open span with its opacity timed to the height (reveal + growth = one motion) — do not gate it back on the settled phase (drops taps) or fade it on its own timeline (reads as two motions)
- Do not add a rule, material or layout that only one engine gets — iOS and Android must render the app identically. In particular do not reintroduce `@supports (-webkit-touch-callout: none)`, the WebKit-only sniff: it silently made Android's date fields shorter and its focused fields slower to take a tap. A vendor-prefixed property paired with the standard one, or inert elsewhere, is fine. The sole exception is the PWA install prompt, where the OS flow itself differs
- Do not delete a user record outright — `deleteEntity` is a **soft delete** into Recently Deleted (30 days) and pushes an UPDATE; only `purgeEntity` writes a tombstone. Push a real delete when the user merely binned it and the row is gone on every device with nothing to restore. The one exception is discrepancies, which are import bookkeeping regenerated by the next report and stay hard. Schedule entries USED to be — that reversed when duties became hand-editable
- Do not merge the dashboard's two pages back into one, or behind a toggle again. The Flight Deck (`/`) and the Summary (`/summary`) want opposite layouts — an instrument read in two seconds versus a month's review — and one layout serving both is what makes a dashboard a spreadsheet. The Flight Deck is laid out TO the height (no scroll), the Summary is an ordinary scrolling page
- Do not change a figure in `fdp-tables.ts` without changing `fdp-tables.test.ts` FROM THE REGULATION first — that test transcribes the Fifth Schedule's own numbers, so it is the check ON the tables rather than a copy of them. Same for `rest-period.test.ts` and paragraph 3
- Do not answer "when am I legal" with a single rest-rule lookup — para 3(1)(a)/(b) turn on whether the rest period AS PROVIDED includes a local night, and that grows as the crew member waits. `calculateRestUntilLegal` takes the earlier of "wait for the night, then 10 hours" and "don't, so 12"; a one-shot test at the 10-hour mark reported 12 hours for rest that was legal at 11½ (06:26 shown where 06:00 was legal)
- Do not present a standby as OFF DUTY. It is not a flight duty period and must never reach an FDP gauge, but the crew member is committed and contactable — the panel gauges the standby's own window with the rest clock running beneath it, and the annunciator names it
- Do not treat the rest sub-rules of para 3(1) as alternatives — they are joined by "and", so every applicable one must be met and the requirement is the LARGEST of them. As an if/else chain an 11-hour duty resting without a local night asked for 11 hours instead of 12. The same rule holds in `calculateRestUntilLegal`, which had the chain long after `calculateRestPeriod` lost it — that one is the countdown a pilot reads off the dashboard
- Do not reintroduce a definition the FIRST SCHEDULE already gives. `lib/utils/roster/regulation-definitions.ts` is the vocabulary the Fifth Schedule is written in, and the three terms that were assumed were all assumed WRONG: a local night is any 8 contiguous hours in the **2200–0800** window (not a fixed 22:00–06:00 band, and not any overlap with one), a rest period commences **one hour after free of all duties** (not 30 minutes after gate-in), and "acclimated" is **3 consecutive local nights free of duty in a zone** (not proximity to home base)
- Do not read a rest's local night in the arrival zone — the owner's ruling is 2200–0800 SINGAPORE time wherever the rest is taken (`LOCAL_NIGHT_ZONE_MINUTES`). Acclimatisation's own local nights stay in the zone being counted
- Do not classify an early start or a late finish from ACTUAL times — the First Schedule says scheduled departure / scheduled arrival, and a delayed arrival read as a late finish made para 4 ask for 24 hours
- Do not end a duty period at gate-in. Para 7(2) requires 90 minutes of checks around the flying with at least 60 before it, so at least 30 minutes of post-flight checks are still DUTY — and the rest period commences an hour after that, not 30 minutes after the aeroplane parks
- Do not decide an FDP table from the departure airport's offset alone. `applyAcclimatisation` re-derives each duty against the zone the crew member was acclimated to **as at that duty's report time**, from the duties before it — reading the duty's own arrival zone would let landing somewhere instantly justify its own table. It must run between `mergeDutyPeriods` and `calculateAllRestPeriods`, because the rest calculation reads the corrected figures
- Do not classify a duty's circadian state where the duty period is BUILT — early start, late finish and the window of circadian low are all defined in ACCLIMATED time, and acclimatisation is a property of the whole timeline. The producers store the raw instants (`departureMs`/`arrivalMs`/`takeoffLandingMs`) and `applyAcclimatisation` does the classifying. Carry all three through `mergeAdjacentDutyPeriods` too, or a merged overnight — precisely the shape that lands in the window — is classified against half of itself
- Do not read the window of circadian low against a duty period or a cruise — it is defined "in relation to a **take-off or landing**", 0200–0459. A sector airborne at 2310 and landing at 0650 is over the window for its whole middle and touches neither end of it
- Do not track paragraph 4 inside `calculateRestPeriod` — 4(2) reacts to the two duties BEFORE the one whose rest is being measured, so neither duty in a pair can see it. `calculateAllRestPeriods` carries a `CircadianState` (`stepCircadian`): two consecutive disruptive FDPs make 24 hours OWED before every disruptive one until a DAY OFF (34h with a local night) ends the series; an ordinary FDP breaks the run but does NOT discharge it, and neither does a 24-hour rest. And do not ask 24 hours before a disruptive duty merely because the one before was ordinary — a series runs between days off (the owner's reading, tested against the owner's rosters), so that rest is paragraph 3's
- Do not draw an FDP breach to the sign-off, or the FDP maximum round the whole duty — the FDP ends at the last on-blocks (`fdpEndMs`, `fdpLimitMs`), and the post-flight half hour after it is duty. And do not start the rest bar at the sign-off: rest commences an hour later (`RestBefore.startMs`)
- Do not treat a flight with no wheels times as never touching the window of circadian low — every PLANNED sector and older logbook rows carry out/in only, so the gate time and a usual taxi from it both stand in for them (`wheelsInstants`). Silence there is the permissive way to be wrong.
- Do not count only the LONGEST sector for the para 14(2) adjustment — the schedule says long sectorS. Two 8-hour sectors are 4 effective sectors under Table A, not 3, and under-counting raises the FDP maximum. Pass `sectorMinutes: number[]`, and carry `DutyPeriod.sectorMinutes` through `mergeAdjacentDutyPeriods` or a merged overnight silently loses the adjustment
- Do not apply the para 14(2) long-sector adjustment to an augmented crew or to Table C — it applies where the crew "only consists of 2 pilots", and an augmented crew's ceiling comes from para 15 instead
- Do not grant the augmented-crew extension without `inFlightRestFacilities === true` — para 15(3)(b) forbids any extension without rest facilities, and UNKNOWN must withhold it rather than assume in favour of a longer duty
- Do not swap `DEFAULT_FTL_LIMITS` for the cabin-crew figures. Para 12(1) gives FLIGHT crew 90h/14d and 180h/28d; 12(2) gives cabin crew 100h and 200h. This is a flight-crew logbook
- Do not derive a duty's report time from the ACTUAL gate-out. It defaults to the ROSTERED report (`scheduledOut − PRE_FLIGHT_CHECK_MIN`), because a late aircraft under a crew who reported on time is the ordinary case and does not move the report — deriving from the actual OUT slid the duty's start forward with the delay and made the duty look SHORTER than it was (23 minutes hidden on the owner's TR566 duty; three hours on a three-hour delay, with the panel then offering FDP that does not exist). `FlightLog.reportTime` is how a genuinely moved report is recorded
- Do not treat para 10(b) as a variation on 10(a). Under 10(b) the FDP window opens **4 hours after the ORIGINAL report**, which is EARLIER than the actual one — so part of the FDP is already spent when the crew member walks in. `DutyPeriod.fdpElapsedAtReport` carries that, and `ActiveDuty` keeps two clocks (`elapsedMinutes` for the crew duty period, `fdpElapsedMinutes` for the FDP) because only that branch separates them
- Do not give a standby an FDP maximum, and do not let one reach an FDP exceedance check — it is a DUTY period but not a FLIGHT duty period, so paragraph 14's tables never applied to it. `maxFdpMinutes: 0` read as a limit makes every standby a full-length exceedance. Its cap is para 6(2)(a)'s 18 hours. `applyAcclimatisation` skips it (a lookup on 0 sectors would hand it the one-sector figure) and `mergeAdjacentDutyPeriods` will not merge it with a flight duty
- Do not treat a home standby as a duty to rest FROM, called out or not — by the owner's ruling it is rest, and the rest period runs straight through it. `isRestingStandby` is the test and `calculateAllRestPeriods` / `calculateRestUntilLegal` are the two places that skip it. Treated as the duty to rest from, a CALLED-OUT one gave the flight it became a rest of −1:00. It still contributes its 20%, and for days off (para 5) it is a duty
- Do not count a simulator session as a sector, give it para 7's pre-flight hour, or give a session-only duty an FDP maximum (para 9) — and do not let a positioning-only duty have one, or let positioning after the last flight extend the FDP. Read "is this an FDP" through `isFlightDutyPeriod`
- Do not count "3 consecutive local nights" inside one duty-free gap only — the run carries across duties in the same zone (`stepNights`)
- Do not evaluate a para 5 window outside the span the known duties cover, or count a day off anywhere but between two known duties — missing data must never produce a violation
- Do not let `mergeDutyPeriods` consume a date for a NON-FLIGHT duty. Only a schedule flight duty is an alternative record of a logbook duty; a standby is a different duty that happens to share the day — and the day it shares with a flight is the day it was ACTIVATED on, so consuming the date dropped the one standby whose hours needed accounting for and hid the pair from `truncateActivatedStandby`
- Do not answer "was this standby called out" in two places — `findActivationMinute` is the rule, with `truncateActivatedStandby` (duty periods) and `standbyActivation` (schedule entries + flights, for the roster page) as its two callers. And read the ROSTERED report when finding it, or a pushback delay moves the activation later and credits duty hours as standby
- Do not let a standby into the dashboard's active-duty search — it would become the ACTIVE duty carrying `maxFdpMinutes: 0`, so the panel reads as a flight duty whose limit failed to compute. `DutyStatus.standby` is its own band
- Do not hard-delete a roster duty, and do not let a binned one be matched by `bulkUpsertScheduleEntries` — updating a deleted row silently resurrects a duty the user deleted, the same rule the flight reconciler follows. Every read filters `isLiveEntity`
- Do not open what is behind a row in a sheet, a dialog or an in-list expansion on a page with a detail panel — it opens IN the detail panel (see "Main / Detail on every page"). The discrepancy resolution was a sheet over the list it was chosen from; account was one long scroll with accordions
- Do not open anything tapped on the FDP timeline in the detail panel — a tap on it is part of reading it, and on a phone the overlay covered the chart on every one. The page takes the full width instead (`useMainPanelFullWidth`) and gives the panel back only to the Legality Check
- Do not start a `PageContainer` page's content closer than `pt-4` under its title (`pt-3` on a flat page, which has no sheet edge between) — every page on a sheet is `px-panel pt-4 space-y-4`; the FDP page's `pt-2 space-y-2` put its card hard under the header once its title had gone up into the bar (the owner, Dec 2026: "card is too close to button. Not like the other pages"). Every sheet: the Summary's content sat on the sheet's top edge with no gap, the briefing's 4px under it, New Airport's 20px (the owner, Dec 2026: "ensure uniformity for all sheet") — all `pt-4` now, the Flight Deck's too
- Do not let an app scroller scroll SIDEWAYS — `PageContainer`, `DetailFormPanel` and the dialog scrollers carry `overflow-x-hidden`. Glass inside one reaches past its own box by its edge-blur margin (`.GlassEdgeReflection`'s negative margin), so a segmented control on Discrepancies gave the page 14px of sideways play. Clip at the scroller, never on the glass, which would cut its shadow
- Do not listen for `beforeinstallprompt` in a component — the install banner's module captures and spends it at page load, before any page mounts. Read the offer through `useInstallOffer()` (`pwa-install-prompt.tsx`); the account page's own listener never saw an offer, so its Install button only ever showed manual steps
- Do not put the duty or currency form back in a sheet over the page — a selected duty or currency opens in the DETAIL panel (`DutyDetailPanel` / `CurrencyDetailPanel` on `DetailFormPanel`), beside its list on a tablet and as the overlay on a phone, like a flight or a crew member; a sheet covered the very list it was chosen from. And keep their forms a DRAFT over the live record (`useDraft`), never a copy seeded once — a copy goes stale at the next pull and saving it reverts another device's edit
- Do not count a standby's full length toward the 90h/180h limits — para 6(7) counts **20%** of home standby, and para 6(3) folds AIRPORT standby into the rest period or the following FDP so it contributes nothing separately. `countedDutyMinutes` carries the discount and `calculateRollingStats` reads `countedDutyMinutes ?? dutyMinutes`, so every ordinary duty is untouched
- Do not leave an activated standby at its rostered length (para 6(6)) — `truncateActivatedStandby` cuts it back to the following duty's report before the 20% is taken, or the called-out hours are counted twice: once as standby and again in full as the duty they became
- Do not put flights back into `scheduleEntries`. The roster holds NON-FLIGHT duties only — standby, ground, leave, off — precisely because they have no logbook counterpart and so nothing to reconcile. A parallel record of flights needing reconciliation against the logbook is what made the old roster heavy. And do not add standby as a `FlightLog.entryType` instead: it puts non-flight rows in the legal flight record and breaks the fixed-height card the virtualised list depends on
- Do not drop a non-flight schedule row on the floor. `schedule-parser` used to offer every one to `tryExtractSimDuty` and skip whatever was not a simulator, which is why standby had NEVER been extracted; `tryExtractGroundDuty` runs after it. Normalise the window to UTC and remember the conversion can move the DATE — 06:00 SGT is 22:00 the previous day, and the app keys a duty on its UTC date
- Do not clamp a duty's report to midnight of its flights' date — a 00:30Z departure reports at 23:30Z the DAY BEFORE. Put the duty on the date it was reported for (`dutyDate` in `createDutyPeriodFromFlightGroup`), so every reader building an instant from `date` + `reportTime` gets the right one; keep its id on the flights' date
- Do not compute an FDP maximum anywhere but `deriveMaxFDP` — it is the ONE derivation, and every stage (both producers, the overnight merge, the acclimatisation pass, the hypothetical-duty builders) goes through it. Four sites recomputing it from whatever inputs each had is what put 10:15 on a duty the schedule allows 12:15 for
- Do not enter Table A on `reportTime`. That is when the duty STARTED; the table is entered on `fdpStartLocal`, which is the **original** (scheduled) reporting time in the DEPARTURE station's clock. Para 10(a) is explicit — a delay under 4 hours keeps the maximum on the original report while the FDP starts at the actual one — and a 23-minute pushback on a 2150 report crosses into the 2200–0559 band and takes an hour and a half off the maximum, which then reads as an exceedance the pilot never committed
- Do not HARDCODE an FDP maximum, ever. Under CAAS Reg 14 it moves with report time, sectors, crew complement, acclimatisation and the long-sector adjustment; `DutyPeriod.maxFdpMinutes` already holds the figure `calculateMaxFDP` computed for THAT duty, and `fdpTableUsed` is printed beside it so it can be checked. A duty with no computed maximum shows a dash, not a default — a default is a number somebody might fly to
- Do not add a 7-day duty figure to the dashboard. CAAS imposes 14-day and 28-day duty caps (Reg 12) and 28-day/12-month flight caps (Reg 107); a 7-day limit is not in the regulation and printing one is worse than printing none
- Do not turn the legal page back into a stack of glass cards — six cards' borders, radii and margins cost ~120px of a phone's height, which is the difference between it fitting and not. One surface, hairline `divide-y` rules. And keep it `max-h-full`, not `h-full`: stretching makes the one `flex-1` section absorb every spare pixel and leaves a hole under the last requirement
- Do not fall back to the fullest rolling limit for the "tightest" constraint — a limit REFILLS, so 41% of a 12-month flight allowance is not tight, and reporting it named the least urgent thing on the page. With nothing flagged the answer is the nearest EXPIRY, which is why only `currency` requirements carry `daysUntil`
- Do not sort currencies and rolling limits into one grid. They are different kinds of thing (days that expire vs hours that refill) and mixing them is what made the panel unreadable at a glance — separate bands, and keep the limits PAIRED (Duty 14d/28d, then Flight 28d/1y) rather than four rows sorted by urgency
- Do not split 90-day recency back into separate takeoff and landing cells — they are two halves of one question, and urgency-sorted they did not even sit beside each other. One cell answers with the binding half; expanding shows both
- Do not turn the currency band back into a column of full-width rows, and do not give a currency cell a bar. A currency is a name and a number of DAYS — one small fact — so it is a figure over a caption in a grid read at a glance; a bar belongs to the limits band, where the number really is a fraction of something. And do not expand a cell IN PLACE: one cell opens at a time, in the detail panel, with a ring left on the cell it describes
- Do not tint the currency cells that are MET. The status ramp means met / close / not met, so tinting all of them paints the whole band and leaves the one flagged cell nothing to stand out against
- Do not put rest back in the currency band — it is a property of the duty just flown, not a standing qualification, and a live countdown among expiry dates reads as a different kind of thing. It lives in the duty band, and the annunciator has to fold it into the verdict itself since it is no longer one of the requirements
- Do not print the rolling limits in the duty band as well as the limits band — that was the duplication the rework removed. The duty band carries FDP and flight time for THIS duty only
- Do not derive the duty band's bar colour from how full it is — state the tone. A nearly-full FDP bar is a warning and a nearly-full REST bar is good news; deriving it painted a fully-rested pilot amber. And do not put a standby's window on the status ramp: how full it is is a magnitude, not a verdict (`RAMP.info`)
- Do not print a rest's span to legality as its minimum — "Min 11:56" read as a miscount; it is "10:00 + night" (`restMinimumText`), with Legal From saying when
- Do not light the flight page for something that is FINE — no green tick, wash, bar or dot (dark cockpit: `TONE.current`, `REQ_TONE.ok`, `RAMP.ok` are neutral); only amber and red, each with its icon
- Do not let a card that navigates close before the route has changed — it holds over the dashboard until the page arrives, or a slow page shows the tile and the dashboard in between
- Do not wrap a card's actions in `dismiss` a second time — `render(dismiss)` already did, and `useBackDismiss` ignores a second dismiss, dropping its follow-up (the footer closed and never navigated). And do not shrink a card back onto its tile when it is navigating away: it fades in place
- Do not leave a label inside a `data-morph-stretch` picture without its `data-anchor` ("center" for one centred on a tick, "end" for one pinned right) — engines spell a computed `translate` differently, and a label scaled about the wrong edge drifts through the morph and snaps when the copy goes
- Do not put a cabin crew member in a seat, `additionalCrew` or a crew card — they ride on `FlightLog.cabinCrew` for the Flight Deck only; the logbook is the flight crew's
- Do not draw a TILE's time strip's ticks at two heights — `HourLines`: one line an hour, every one the strip's full height, every sixth bold (the owner's reference), the bars over them
- Do not give a card a header of its own shape — every card is `CardShell`: the title bar (with the card's actions on its right), the content, the dots. Do not put a footer line back, or call a weather re-check "Refresh"
- Do not title a card with the tile's eyebrow ("Off Duty", "Next · …") — the bar is the section's name (`WIDGET_TITLE`), the eyebrow sits under it
- Do not wrap a face in a plain block in Arrange (or anywhere a face is drawn) — the face expects the tile's flex column; the airport station's corners collapsed to nothing in a block ("blank" while sorting)
- Do not print a runway's length by hand — `formatRunwayLength` with the pilot's `display.runwayLength` (feet by default)
- Do not sort a duty's legs by OUT-else-schedule and stop there — `inFlownOrder` after it, or a late first leg follows the way back and its FDP ends a sector early
- Do not read a source's "actual" departure as an OUT, or its landing as an IN — `liveTimes` says which each is; and do not offer NOW, "not going?" or a delay on a flight a source has seen go
- Do not say a flight is cancelled on one source where another has it going (`saysCancelled`), and never record it unasked
- Do not work out when a flight gets in from its block where `flying` is on it, or in a second place — `expectedIn` / `estimateDutyIn` / `plannedArrivalMs`; and do not say a leg is late because it LEFT late once it is off blocks
- Do not show a figure in the flight form that the row does not hold, unless something it is worked out from was changed there; and do not add an hour category's rule to the form or the store alone (`autoCategoryTimes`), or call `recalculateFlightFields` with `undefined` for switches that can be read
- Do not take a source's estimated ARRIVAL as a delay before the flight has left, or its estimated departure as news where it repeats the schedule (`estimateDutyIn`); and do not read a forecast, a NOTAM or the sun at the schedule of a flight known to be late (`brief.duty.expected`, `useExpectedTimes`)
- Do not read "-00:00" on the flight record as UTC, and do not take a live schedule over the logbook's unasked (`retimedTo` offers it)
- Do not hide an amber figure on the leg's line for want of room: the block gives way to it, or the tile's edge has no reason
- Do not say a delay from the schedule alone, or on every leg — `legDelay` speaks from 10 minutes and only for a live estimate; the duty tile's line only when the estimate is within the hour of the latest IN (`estimateConcern`)
- Do not read a currency's days left off the stored `daysRemaining` on the Flight Deck — it is as of when the currencies were READ; pass today to `currencySummary` (`todayMs`), and read them as of the timeline pointer's day once it is away from today
- Do not count the timeline's marks from one far-off midnight — `clockMarks` takes the `midnight` function and counts each day from its own (a zone's offset is not fixed for all time)
- Do not subscribe the deck timeline itself, or the page, to the pointer — the strip re-rendered every mark and bar on each frame of a scroll, and the page every tile at each midnight crossed. A part that shows the pointer subscribes on its own (`PointerLabel`, `NowChip`, `JumpButtons`); a tile read on the pointer's day reads it in the tile (`useBriefAtPointerDay`); a gesture's handler reads `getDeckPointer()`. And do not zoom the timeline about the pointer on a pinch: it holds the time under the fingers, as the FDP chart does (`placeAnchor`)
- Do not end the deck timeline's FDP in a straight edge joined to a dashed one — the maximum is a dashed box of the whole allowance from the report, the FDP a box with its own rounded end inside it
- Do not read the chosen duty or the pointer through `useDeferredValue` — a deferred render is thrown away by every frame of the scroll (the timeline reads the pointer store), so the tiles changed only once the scroll stopped (the owner, Dec 2026). The duty is read as it is (one render per duty crossed); a face that reads the INSTANT subscribes to it keyed (`useDeckPointerKey` — the minute, the day), so it re-renders when its key moves and nothing else does
- Do not show the currencies as of TODAY on a LATER duty — `currencyAsOfMs` forecasts them to its report (`currencySummary`'s `asOfMs`), dots and figures alike, and the tile and card say the day
- Do not give the face and the card two copies of a shared fact that crossfade — tag both `data-morph` with one key and let `runSharedMorph` fly it. And do not put a spring with any bounce on the card's surface or the flying copies — one eased tween for both, or what travels wobbles before it settles
- Do not let a comparison's side be taken on a SIGNED or LOCKED flight — the Discrepancies page refuses with a toast as the flight form does; `updateFlight` itself does not check, so every caller that writes a pilot's figure from a list must
- Do not drop a Bin row by its id alone — ids from different tables can collide; key by `binKey` (kind and id), and put a row back when its restore or destroy fails
- Do not write a raw "YYYY-MM-DD" into text a pilot reads, a stored note's message included — `formatDay`
- Do not fix the bento's columns past a phone, floor its rows, or size its rows by their content or as a share of the height — one target cell (`TARGET_CELL_PX`) on every device, the screen's own count of columns and rows ROUNDED, each stretched to meet the edge and the foot (`deckMetrics`), so there is no band of empty screen and N × N stays square to the eye. A phone keeps six columns. Store an arrangement with the cells it was made on and SCALE it to the screen (`rescalePlaces`), never clamp a different screen's places to it; generate the defaults for the screen (`defaultPlaces`), never a table for one size; and end the deck one grid gap over the nav (`--deck-bottom`), not `--chrome-bottom`. And do not let a tile go below `TILE_MIN_PX` (`minSizeOf` in cells at the screen's cell): pass the least rows as well as the least columns to every placement call. And do not pack the tiles or grow one into an empty cell: a tile has a PLACE (`TilePos`) and an empty cell stays empty, as on a home screen
- Do not float a chip over the Flight Deck's grid for something the timeline owns — Return to Now is the timeline's `NowChip`; as a toast-like chip over the grid it hid the tiles and an open card. And do not put a widget dock back in the region card
- Do not put tabs, a second chart or a four-up grid back in the limits card — it is the head, the combined chart, the four limits one line each and two rows; the owner found the layered version "too cluttered to digest"
- Do not let `useBackDismiss` pop an entry by its URL alone — a page visited and come back to by a tab is a NEW entry at the same URL, and the marker under it is not the one showing (`showingOwnEntry`); and keep the Flight Deck card's marker tied to the deck's route (`active`)
- Do not scale a shared-morph box pair about its left edge — place each copy by where its content starts (`contentOffsetOf`), and crossfade a text that wraps on one side only (`linesOf`)
- Do not give a crew member's count on a leg from before the LEG — from before the duty (`crewOnDuty`'s `duty`), as the card's
- Do not draw a limit's stretch past the limit in any colour but red, whatever the state at the pointer
- Do not hang a card's content from the surface's LEFT when its tile is on the right — it hangs from the side the tile is on (`fromRight` in `WidgetSheet`: the face, the card and the copies' layer), or the card slides in from past the screen's edge
- Do not close a Flight Deck card because the page was left — set it aside (`active`) and show it again on return; and do not draw the flights tile's crew as a panel down its right again (`CrewStrip` across the foot)
- Do not let the currency dots look further than six months, size them from the grid instead of the measured room (`currencyFacePlan`), or draw them in a viewBox without the ring's margin
- Do not put the four limits back on the tile as separate charts, pages or a list, or let its chart jump from one limit's line to another's — the tile is ONE combined line (`headroomAt`: the fewest HOURS left of the four at each instant — never a share, which called 10% of 1000h as close as 10% of 90h) with a band naming the binding one; each limit alone is the card's tabs. And do not bring back "If It Runs Late" / spare-time rows: the owner found them of little value. And keep the limits card's rows the same set for every limit, or the card changes height (and moves) under the tabs
- Do not draw a limit's sparkline running DOWN to a limit at the foot again — it plots the hours USED climbing toward the limit line near the TOP, the large figure is what is USED over "/90" at the bottom RIGHT. And do not say what one duty adds as if it were the next change: the next change is `nextLimitChange` (today's still to come, else the next day's hours rolling out AND in), and on the Flight Deck's limits "+" only ever adds hours and "−" only ever removes them
- Do not date a flight's briefing by the flight's own date — `flightBriefingId`: the OFP dates it by its scheduled OUT, which a red-eye's actual OUT has moved a day on
- Do not write an aeroplane over one a flight already names without asking — not from an OFP, a lookup or a launch pass (it undid the pilot's own edit at every launch). Fill a blank, ask at the import (`confirmAircraftChanges`), say the difference where the flight is shown (`otherAircraft`, `OfpAircraftNote`); and keep the launch pass (`applyRecentBriefingAircraft`) out of `lib/briefing/import.ts`, which pulls in the PDF reader
- Do not size dashboard tiles in twelfths or tap through width chips again — a phone is six columns by five tile rows, a tile placed and sized in them by the active tile's edge handles (`resizeFrom`, `placeTile`, `setTilePositions`); and hand every face its placed SIZE in thirds (`faceSizeOn`) rather than letting it guess from the viewport
- Do not put an alert icon (⚠, an octagon, a state glyph) back on the Flight Deck — concern is the tile's edge and the reason's colour; a tally is "+2" in colour. And do not mark a menu's chosen row with a tick: it is lit like the nav's tab
- Do not draw a landing arrowhead under the runway's round cap — it hid its tip and read backwards; the approach comes in dashed to an arrowhead clear of the cap (`RunwayDiagram`)
- Do not stop `largestCircle`'s rectangle check at a TIE with the best circle so far — a tie goes to the one nearer the centre, so it must be clear of every rectangle (stopping there put the ring over the wind text)
- Do not size the airport tile's runway diagram by a fixed number, move it off the tile's centre, or put a line of text across the middle of the tile — the text keeps to the corners and the ring is the largest CENTRED circle clear of each line of them (`centredCircle`, measured in `offset*` layout values in a ResizeObserver) — and of the corners' RESERVED room (`ReservedCorners`), never this airport's text alone, or the ring moves from airport to airport. A corner that can say more needs its reservation widened. And do not name cloud above 3,000ft on the tile (`LOW_CLOUD_FT`): a high layer is no concern on the approach
- Do not split the airport tile back into a weather tile and a destination tile, or put a TAF line, a "METAR 19:30Z" caption or a VFR label on it — the tile is the station (code, QNH, the category below VFR, the wind, the runway diagram as large as the corners leave room for, the runways in use, the low cloud and the temperature); the card is that airport above its METAR and latest TAF, swiped with the tile. And write a cloud layer as the METAR does, through `cloudLayer` ("BKN011"), never "1,100'" or "1.1k"
- Do not run the airport card's pager at its tallest page's height — a page with no report left the dots and the en-route list a screen below it; a non-`fill` `Pager` follows the page on show's height
- Do not call a flight "not logged" flatly, nor "not synced", on a device that has not synced since it was due in: either may be so (`useUnheardSince`)
- Do not offer "not going?" on a leg an hour past its landing (`unloggedAt`): the flight form still records it
- Do not name one of several parallels off the wind (`favouredRunway().ident`), nor read a pilot's note for it
- Do not call a runway "in use" from the wind alone where traffic can be read — `classifyTraffic` on the thresholds is the rule (the reference-point `runwaysInUse` only where none are placed), observations kept 20 minutes, the feed asked only while the page is on screen and for the airport on show. And do not guess a parallel from the side of the airport: the nearest centreline decides
- Do not list or count an airport's runways but through `useRunwayLists` / `airportRunways`, nor off OurAirports' rows unsettled (`settleRunways`): a row with no thresholds is a runway being built
- Do not take a METAR from the live flight source (up to two hours old, none at some airports), or a runway from the weather source: one source per fact, and no fallback that has been measured wrong
- Do not hang a retry on SWR's `refreshInterval` where the component renders often: each render starts it over (`useRunways` has its own timer)
- Do not load the runway dataset into a page or the device, or ask OurAirports per lookup — it is one MongoDB document per airport, read by `_id`; the file is fetched only by a weekly conditional GET (`refreshRunways`), and a refresh rewrites only the airports whose fingerprint changed. Keep `lib/runways/parse.ts` browser-safe (no `node:` imports — the hash lives in `server.ts`)
- Do not colour-code the currencies on the dot calendar — in the card every expiry is ink and only the SELECTED one is coloured (its state's, else the accent), with the days up to it swept; on the TILE an expiry dot is ink, amber or red by its state (dark cockpit). A currency row in the card selects, it does not navigate
- Do not name a crew member's seat by hand ("P1") — `crewRole` reads the pilot's logbook rules (`roleLabel`), the same names the flight form uses
- Do not inset a `Pager`'s window from its tile or card — it runs to the edge (`EDGE_BLEED`) and each page, the dots' row and `below` carry the 12px back (`EDGE_PAD`), so a swiped page moves ACROSS the padding rather than under it (the owner, Dec 2026)
- Do not make a dashboard tile's pages a scroller — the tile is a button; `Pager` swipes a transformed track and swallows the swipe's click
- Do not SCALE the dashboard's card onto its tile, or show the tile under it — one surface grows from the tile's box to the card's (`WidgetSheet`), revealing a card laid out once at its final size, and the tile is hidden for the card's whole life; and do not let anything in the card navigate without closing it first (`render(dismiss)`)
- Do not let one leg's en-route aerodromes keep another leg from naming them — `pickAlternates` picks per leg, and `EnRoute` folds legs with the same set onto one line; a shared "taken" set gave a turnaround's way back the next best aerodromes
- Do not fold the airport card's info by a measurement or a tap, or after a swipe — it scrolls under the STICKY header (`AirportPanel` `sticky`, `useInfoUnder`) and the summary line appears only once the weather picture is under it; keep the reports inside the panel (`children`), the header `-top-3`, and the pager windows `overflow-clip`; and keep its dots at the card's foot (`AirportCardDots`)
- Do not draw the Flight & Crew tile from HALF a phone's row any other way than the logbook's card (narrowed by `date`: full / small / none — never the route-and-number page there) (`LegCardBody` — day large, OUT — block — IN, the route with its gates, the aeroplane and the number, then the crew / foot line by the MEASURED height, `cardFitFor`), and do not pick its variant from face units alone: a 6 × 2 is 126px at 412 and 109px at 360, the same size in quarters
- Do not judge a tile's or an open card's EDGE where the strip comes to rest when it can be read as it scrolls — `LiveTone` (the pointer's day for currency and logbook, its minute for limits)
- Do not let a time tapped in a card change the card's duty — `requestDeckAt` pins the chosen duty until the pilot moves the strip themselves; and route every card time through `TimeTap`, never a bare `onClick` on the figure
- Do not centre a pager's dots over a page foot with nothing left of them — they go to the row's start and the foot keeps clear of them (a 2 × 2 airport's dots ran into "Q1010")
- Do not name a limits band stretch by its SHARE of the width — `bandLabel` by its px (a 2 × 3 cut "Flt 28d" to "lt 28")
- Do not give a phone's tall currency tile the wide grid's divided rows (`CurrencyFill` is for `FACE_WIDE_COLS` and up), or let a figure's name wrap under it (the figures side by side lose their baseline)
- Do not let a sun widget's ✈ wrap over its arrow — narrow it is the arrow alone (`Phase bare`)
- Do not put anything on the deck timeline outside its absolute `[contain:strict]` wrapper — the pointer label's rolling digits change every frame of a scroll, and outside it each change laid out the whole page
- Do not let a leg off blocks and not down carry an estimated IN in the past on the duty in progress — `estimateDutyIn` holds it at now (`nowMs`, passed only for the duty in progress); and do not label a duty IN "Sch" unless it IS the schedule (the last leg's scheduled IN)
- Do not format a reference Zulu clock (beside the pilot's own, or a NOTAM's) with `formatInstant` — `formatZulu`, so a 12-hour setting never drops its Z
- Do not draw a timeline date label that runs off the strip's edge — half a date read through the edge fade (`DayLabels` skips it); and keep an `EmptyState` inside the page's gutter (`px-panel`) like every other page's
- Do not write a Flight Deck time with a hard "Z" or off a stored `HH:MM` — go through `brief.clock` at the instant (`legEndTime`, `scheduleRange`), so the leg card follows the pilot's clock (Zulu or local, 12 or 24 hours) as the duty card does; it wrote "11:16Z" beside a duty card in local time. A 12-hour time in a figure or a leg sets its AM / PM small (`ClockText`)
- Do not number an hour axis off `brief.clock` — a 12-hour clock gave the FDP bar "12, 02"; the hour figures are 24-hour on the display clock, counted on it (`FdpBar`'s `hourOf`), as the timeline's
- Do not leave a card blank where its tile says why — the Flight & Crew card says "Nothing rostered" (or the standby) as its tile does, and an empty tile is its section's label over the reason, the airport's too
- Do not key a list that moves with the pointer by its START (`HeadroomSpark`'s band runs): the first stretch was a new element at every grid step — by place
- Do not draw the duty tile's or card's FDP bar in any other look than the timeline's (`FdpBar` on the shared `DUTY_FILL` / `FDP_FILL`: duty box, dashed maximum, FDP box, legs flown in ink and to fly in the accent, the pointer reaching past)
- Do not show a card without its tile's edge — the sheet keeps `TONE_BORDER` open and closed alike
- Do not let a card line appear only away from now (the currency card's "As at …" is always said, "today, 8 Dec 26" at now), and do not lay the currency dots from the grid's left edge: centre the columns the start fills (`CurrencyDots`' `shift`)
- Do not leave a duty's report time out of the first leg — the tile's foot line says it where a later leg says its turn (`legFootLine`), and the card's first leg leads with a Report row. In the air both are the LANDING (`landingOf`)
- Do not ask aviationweather.gov for alternates: they come from the TAF snapshot's own position index
- Do not light a rest that will be done before the next report — "Legal from 22:00Z" is nominal (dark cockpit); only a report inside the rest is red
- Do not push a tile past the deck's room to make room for a drop or a resize — refuse it (`placeTileOnScreen` with `deckCapacity`); and do not measure the deck's rows off its own height (it grows with its tiles) — off the scroller less `[data-deck-probe]`
- Do not give the Flight Deck's grid a scroller of its own, or float Arrange's controls over the grid — the page scrolls under a sticky timeline (`[data-deck-head]`), and Add Widget / Done are `ArrangeBar` in the timeline's place
- Do not move the page under an open detail or card when a slide along the bar begins: move what is on screen, and let nothing that left with the slide be drawn again as the route changes
- Do not take a lit tab for the page on screen: compare the path (`atHome`)
- Do not navigate a tab of the bar on the CLICK alone for a touch — a held press gets no click on Android; it opens on the `pointerup` over its tab. And do not drive the slide's carousel by the finger, show two placeholders at once, or fade the page under a blank sheet — the lens drives it, one item a time at 1.5× on a bell, the page itself the origin's item
- Do not drop the deck's hold on a flight opened from a card when the page is left — the flight stays open in the deck's detail panel, and dropped, the card was drawn over it on the way back
- Do not hardcode a tile's place, or bring back an Arrange button — a long press on a tile enters Arrange with it in hand (`beginArrangeFrom`), and the pilot places and sizes it there. Work a push out from the layout the gesture BEGAN on, never from the last step, or a tile carried past others drags them with it. And bump the tiles in the way DOWN a row at a time (`pushTilesDown`), never send one to the nearest free place first — that sent the tile under an enlarged one to the foot of the screen. And do not let the bento GRID scroll at all: the page does
- Do not merge the duty back into the flight tile, or draw a strip inside either again — the page's timeline (`DeckTimeline`) is the ONE picture of the duties; the duty tile is its line and figures, the flight tile its legs with the crew on the right. And draw the timeline's ticks as whole-pixel lines, never a repeating gradient (a fractional period blurs them)
- Do not let a face truncate its way down to a small tile — give it a smaller variant (fewer figures, one-word captions, a picture in place of words; the short / narrow / roomy rules in `faces.tsx`, `duty-clock.tsx`, `extra-widgets.tsx`) and check it with each tile alone at every size
- Do not step the timeline's < / > from the CHOSEN duty — from the pointer's instant (`neighbourDuty`); in a rest the chosen duty is the next one, and stepping from it skipped a duty. And do not give its marks fixed steps or a label without its room: `deckTicks` picks the interval so labels never overlap, on clock multiples so a zoom never moves them. Do not give it a figure under the hour (its 15m / 30m lines stay unlabelled), drop the year off a day outside the current one, round a tick's position, ring the chosen duty (it is lit, the rest dulled), draw the maximum at another height than the FDP's box, or hold its drawn window as a scroll position (`viewAt` is an instant — in pixels a zoom drew empty frames). And do not give it an end: it is a window that moves on round the pointer (`needsRecentre`), and a span drawn wider than `MAX_INNER_PX` is cut (bars too)
- Do not leave a standby's deck with empty cells, and do not store the standby's layout — `fillLayout` derives it from the pilot's arrangement each time
- Do not bring back a duty menu, or choose the duty anywhere but the timeline's pointer (`selectAt` → `setChosenDuty`). Do not set React state per scroll frame for it either: the pointer is a store, the duty is set only when it changes, and only the limits tile and the pointer's label read the pointer
- Do not read the Flight Deck's limits off the continuous 14 × 24h window — `limitsAt` reads the regulation's whole UTC days up to the pointer (`rollingDaysAt`), so hours the day rule has freed never read as an exceedance; and never show a limit's figure without saying it is what is LEFT
- Do not place the deck timeline's pointer at 50% of its box, or read the pointer's instant off `scrollLeft` alone — the pointer sits at `pad`, the content's own origin, and a placement's remainder the scroll offset cannot take is moved onto the content as a transform (`residual`) and added back on every reading (`atPointer`); without it each zoom step put the instant up to half a pixel off the pointer (the bars shook) and the now line a pixel beside it
- Do not put more than one short line in an airport station's corner where the dots' row can carry the wind — every line in a corner is distance the centred ring loses; and do not reserve a corner wider than its text can realistically be (`reservedCode`)
- Do not let the currency dot grid's column count follow the start day — `weeksFor` fixes it per look-ahead, or the dots resize as the pointer scrolls
- Do not reveal a kept-alive page after a theme change without `data-theme-settle` — its skipped styles catch up on the reveal and every colour transition runs
- Do not write a day on the Flight Deck in two conventions — the currency tile's day is the display clock's (`displayDayKey`, UTC under Zulu), the limits tile's
- Do not close and re-grow a card for a flight opened from it — the sheet is `suspended` under the flight and shown again as it was, and only once the flight is on screen (`behind.seen`), never on the tap
- Do not travel the deck timeline with the browser's smooth scroll (`scrollTo({ behavior: "smooth" })`) — a touch during a native scroll animation only stops it and the phone swallows the tap; the travel is the strip's own rAF animation, stopped by the pilot's press, wheel or key
- Do not unmount the phone's detail overlay the frame its selection clears — it pops out (`.detail-pop`), mounted and `inert`, with its contexts held (`FreezeDetailPanel`); and animate it by transform only
- Do not set the Flight Deck's card aside under a flight on a timer — wait for the overlay's slide to END (`useDetailOverlayCovers`); and draw the card's tile whenever the card is set aside (`tileUnderCard`), or an empty place shows in the grid
- Do not navigate to a page that is "reached from" another without `setNextPageTransition("push")` where depth cannot tell (two top-level paths), and do not animate a route change with anything but transform and opacity — `KeepAlivePages` holds the leaving kept-alive page visible for the slide, or slides a COPY of any other page (`LeavingSnapshot`); never cache Next's `children` for it
- Do not give the FDP page colours of its own — `fdp-colors.ts` is the palette's tokens (ink for what happened, the accent for what is scheduled, the status colours for limits), and an SVG takes a token through `style`, never a presentation attribute
- Do not reset the Flight Deck's timeline or chosen duty when the page is shown again — it keeps its place. And do not let a duty with a sector not on blocks end at its plan, or at any time of the clock's: `upcomingPlannedDuties` keeps it, `withRunningDuties` draws it on to now and `fdpEndOf` keeps it active until the IN, a live landing, the next duty's report or a day past the plan (`runningUntilMs`, the one rule) — or the pointer passes on to the next duty mid-flight
- Do not key the FDP pipeline's cache on a count and a max timestamp — key it on the input arrays themselves (`computeFDPResult`); a timestamp the edit does not raise is a stale result
- Do not let the gap after a duty whose end is not known select the NEXT duty — it is `open` and reaches to the next report (`choosableOf`). And do not show a leg's or a duty's IN as the schedule once it is known: the logged IN, else a source's actual under "Live" (`timeRow`, the duty card's IN pair), "Sch" only while neither knows
- Do not key a live landing on the duty CHOSEN — the lookups follow the choice, so the landing ended the duty, the choice moved on and the duty ran on again (the bar flashed). It is remembered by flight, add-only (`recordLiveLanding`), and read by the timeline, the duty status and the rest alike
- Do not put a second Back in the header of a page that draws its own — list its path in `OWN_BACK_PATHS` and send its Back through `goBackToDeck` when `useDeckReturn()` names it
- Do not navigate from a Flight Deck card without `markDeckReturn` (`ctx.go` does it) — the page it leads to needs the Back an installed iOS app does not have
- Do not compute an added tile's model (sun, days off, OFP, logbook) when the tile is off, and do not place an added tile by pushing others — `findFreePlace`, else refuse
- Do not leave a tile with cause for concern on an ordinary edge — `tileTones` gives every tile its amber / red border, and the reason inside it takes the colour (dark cockpit: nothing when all is well)
- Do not fly a shared element as its element BOX when it is a line of plain text — `runSharedMorph` boxes it to its glyphs (`textBoxIn`) so the tile's and the card's copies coincide through the crossfade, and an INLINE element's copy gets one line exactly its box's height. Measured: every copy lands within 0.05px of its original at both ends, and the pairs coincide mid-flight; before, copies of inline text landed 1–2px off and the swap to the original snapped. A text with a background or border (the crew's initials) still flies as its box
- Do not fold documents into a "+N more" requirement or line — the dashboard's currency card lists every document (`currencySummary`), by the name the Currencies page uses
- Do not reorder the bento by moving DOM nodes or give its tiles `layout` outside Arrange — tiles stay in `DASHBOARD_TILES` order and the grid places each by its explicit column and row (`arrangeTiles` over the stored places)
- Do not give a flight-page card a title bar, a close button, sections, a disclosure or circles under it, or say in it what its face says — it is the tile lifted: face, a hairline, figures and one-line rows, its actions in the title bar
- Do not put a fact on two dashboard cards — one card per section. The duty and rest card speaks from `dutyState` / `dutyAction` (never the overall `state` / `nextAction`, which lead with a currency), a currency or limit is its own card's, and a later duty's figures are the flights card's
- Do not start a lifted card moving before it is measured — its rest depends on its height, so it is measured hidden at rest and only then starts ON the tile (a transform) and travels to rest
- Do not import a parser, the reconciler or a review dialog into the logbook page — the import pipeline is `import-flow.tsx`, loaded once files are chosen; `UnifiedImportButton` keeps only the button and the picker
- Do not give a flight-page tile a line that wraps or appears only sometimes — one truncated line per fact, or the one-screen phone layout moves as answers land; and do not open a tile's detail on a phone anywhere but its own sheet, grown out of the tile
- Do not read a TAF without the duty's times — highlight the periods within an hour of each leg's time at that airport (`stationWindows`), and lay a change group over what prevails rather than reading it alone
- Do not put the duty band's ring back. The off-duty question is a COMPARISON of two instants on one axis — when the rest becomes legal, and when the next duty reports — and an arc has nowhere to put the second one. It is a timeline with the report as a CARET and the rest still owed as a red band, so a duty rostered inside the rest period is visible before a word is read
- Do not let the annunciator's second line repeat its headline — when the headline is the governing requirement's own remedy, the line is `status.also` (the NEXT flagged requirement, "+N More"), never "Tightest <the same requirement> <its figure>". And do not paint a limit bar green: a limit with room is neutral, colour arrives with caution or fail
- Do not stand every hour category in the flight form's TIME section, or every count in TAKEOFFS & LANDINGS — what the flight holds and the seat's role time lead (`leadsTimeSection`), the rest wait behind one `FoldRow`. A figure is folded only where it is the whole flight over again (`isWholeFlight`), and the fold names it; open, every row stands in its own place, so nothing moves under a + being tapped. Elsewhere in the form never hide a row conditionally to save space (the empty Scheduled rows stay): a row that is sometimes absent is a row to hunt for
- Do not offer NOW on a flight that is not dated within a day of today (`isWithinADayOfToday`)
- Do not draw a past sector with no OUT/IN as scheduled — `isUnloggedPast` makes it a gap (amber "not logged", a `Not Logged` caution on the legal page). And do not flag a simulator that way, or a sector before its UTC arrival day has ended
- Do not shorten a vibration below what the pilot's level says, take `vibrate()`'s true for one that was felt, or give a control a tick of its own where the press already has one (`answerPresses`)
- Do not add a keyboard shortcut that does not go through `isShortcut`, or a `navigator.vibrate` call outside `haptic()` — and never vibrate from a scroll, a render or a timer
- Do not make the logbook's opening scroll run more than once per mount, or over a selection — after the first rows it is the pilot's list, and a programmatic scroll cancels a momentum scroll on touch
- Do not print a bare rest countdown in the annunciator. The hero is `nextAction.headline`, which is the CONTEXTUAL form of the same fact ("Rest short by 3:00", "Rest until 04:36"); a raw countdown there, a copy inside the ring and an "N to go" line beside "Legal from" were three printings of one number
- Do not let `pilot-status.ts` format its own clocks — it is pure, so the formatter is INJECTED (`buildPilotStatus({ formatClock })`, wired by `usePilotStatus(recency, now, display)`). Its own `Intl.DateTimeFormat` was device-local 24-hour with a colon, so a Zulu-configured pilot read one convention in the hero line and another two lines below it
- Do not make the legal page's cells navigate on tap — they open their detail in the detail panel, with the dashboard still in place. The reader came to check a status, and a route change loses the screen they came for. The deep link belongs inside the panel
- Do not replace the sector chain with a list of recent flights — that list showed history, not THIS duty, and could not answer "where am I in a four-sector day". The chain comes from `deriveSectorLegs` off the duty's own route
- Do not let the summary page's flight list grow the page — it scrolls in its own bounded box, so a year-long period cannot push what is below it out of reach
- Do not read an in-progress duty from the logbook alone. `mergeDutyPeriods` prefers the logbook for today, and mid-duty the logbook holds only the sectors already flown — so a two-sector day with one sector logged reads as a duty that ended at lunchtime and the panel falls through to a rest countdown. Pass `scheduleDutyPeriods` into `deriveDutyStatus`; where the roster runs later, the duty is still on
- Do not let a part-flown duty end at its first arrival in the pipeline — `completePartFlownDuties` gives it the plan's shape before rest, para 4 and para 5 see it, and the pipeline runs only through `runFDPPipeline` (one function, tested as the app runs it). And do not end an active duty at its planned end while a sector is still off blocks
- Do not float glass or a blur fade over a dialog's scrolling list. The import review's header and footer floated over its cards on glass — seventeen `backdrop-filter`s (the segmented tabs, two glass buttons, two `ChromeFade`s) re-blurred on every scroll frame: 23 frames over 50ms in a short scroll at 4×, worst 550ms, against 1 frame (117ms) as a plain card, and on a phone the cards faded out under ~300px of blur before reaching the title. A dialog is header / scroller / footer bands on its own surface, with `Button` outline + default. `SegmentedTabs` is on `.control-surface` for the same reason — it always sits in a panel over a flat backdrop
- Do not treat the FDP pipeline's duty periods as the whole plan. `computeFDPResult` filters to `isFlownFlight`, so a sector sitting in the logbook as `scheduledOut`/`scheduledIn` contributes nothing — on a part-flown day with no roster imported there is no plan anywhere, and the panel reads "Roster Clear" and counts down rest between sectors. `buildPlannedDuties` rebuilds the day from the flight rows with scheduled fallbacks; it is for duty shape and FDP only, never cumulative limits
- Do not end the ACTIVE duty at the debrief — the FDP ends at the last ON-BLOCKS, and the duty window carries para 7(2)'s 30 minutes of post-flight checks after it. Keyed off the window the panel kept counting an FDP down for half an hour after the aeroplane was parked. `fdpEndOf` closes it at the last arrival once EVERY sector is on blocks, and not before: an unlogged sector is not a finished one
- Do not measure a duty's FDP to the DEBRIEF — that carries para 7(2)'s 30 minutes of post-flight checks, which are duty but not FLIGHT duty. `DutyPeriod.fdpEndTime` is the last on-blocks and every FDP figure is measured to it
- Do not show "legal from" as the whole answer when a next duty is known. What a rest period has to be depends on the duty AHEAD as much as the one behind (para 4's 24 hours before a duty touching the window of circadian low), so the useful comparison is the rest AVAILABLE before that duty against what THAT duty needs. "Legal from" is the fallback for when nothing is rostered
- Do not format a point in time on the legal page by hand — `formatInstant` joins `useZuluTime`, `timeFormat` and `clockSeparator`, and a page that formats its own clocks disagrees with the rest of the app about what time it is
- Do not tick this page at 1Hz. Nothing on it is shown to the second, so the clock aligns to the minute boundary and holds there; a per-second tick re-rendered the whole panel sixty times for every visible change. Keep the immediate catch-up in a timeout CALLBACK, not a synchronous effect write
- Do not print a figure the gauge already draws, or a countdown the annunciator already runs. "Elapsed" had no denominator beside an FDP line carrying one; "N to go" beside "Legal from" was the third copy of the same number. And the last duty's LENGTH says nothing about whether the next one is legal — its route does
- Do not give a standby its own card shape. It is a duty and must never read as off duty, but the question it raises is the off-duty question — am I legal, and for what — so it takes the same rest gauge and lines with its window added
- Do not format a clock on the legal page without `clockSeparator` — `formatClockDisplay` governs every point in time in the app and this page is not exempt. The view takes it as a prop so the presentational half stays free of the database
- Do not take the FDP maximum, sector count or route from the logbook half of a part-flown duty — Reg 14 sets the maximum by the sectors PLANNED, so a one-sector logbook duty carries a one-sector limit that nobody should fly to. Plan supplies the shape and the limit; the record supplies what has been flown
- Do not let the duty tile's state be cut for the words beside it ("DUTY CO") — `stateLine` (`lib/utils/dashboard/state-line.ts`): the state whole, in its short form where it must, then the load, then the day, each only where it fits
- Do not put a number inside a meter's fill without checking it fits — below `LABEL_FITS_INSIDE` it goes outside the fill instead. A figure clipped by its own bar is worse than no figure
- Do not print "12 / 12 currencies current" — a pilot does not need telling about the eleven that are fine. The panel names the TIGHTEST constraint, and falls back to the fullest rolling limit only when nothing is flagged
- Do not state a problem without its remedy on the legal page. The next-action line is the imperative ("2 landings required"), phrased in `legality.ts` where the shortfall is in hand — not the reading ("landings 1 / 3"), which the requirement cell already shows
- Do not let a FAILED duty computation or flight read reach the legality model as empty data — it reads CURRENT. Pass `unavailable` to `buildLegalityModel`, and never treat an errored read as `logbookEmpty`
- Do not shrink a touch target below `h-9`, or dim the unselected side of a licence-record choice (`OptionPair`) below `text-muted-foreground` — where the row height is fixed, grow the hit area with an `after:` pseudo-element instead
- Do not use `alert()`/`prompt()` for a form's errors or input — inline `role="alert"` text and inline fields. And do not let a flight form render nothing for a missing or binned flight; it says which
- Do not alarm on an empty logbook — 0 / 3 recency there is an app that has not been told anything, not a pilot who lapsed. `logbookEmpty` drops the recency cell and turns a clear verdict into the neutral `getting_started`; it must never mask a real failure (an expired document still raises ACTION REQUIRED)
- Do not let a standing requirement outrank an exceeded FDP — that one is happening right now rather than being true today, and it is the only thing that overrides the legality verdict for the annunciator
- Do not group the legal page's requirements under headings — they are sorted most-pressing-first so the top-left cell is always the thing closest to stopping the pilot. Headings cost four rules and ~56px to impose an order nobody is reading for on a no-scroll page
- Do not put the period controls (calendar, period pills) on the legal page — they do nothing there, and the action bar is the one thing that can push a button under the centred nav pill
- Do not drop `suppressHydrationWarning` from the legal page's clock nodes, and do not assume it inherits — it applies only to the element it is on. Node's ICU renders `GMT` where the browser renders `GMT+0` for the same zone, so the offset mismatches in production even when the clock value agrees
- Do not rebuild the pilot-status model on every clock tick — `usePilotStatus` buckets `now` to the MINUTE, because the model changes state on minute boundaries and the seconds are read straight off the clock by the component
- Do not reduce the legal page's requirement grid to a banner, and do not compute its verdict any way but the WORST requirement — an average or a majority reads one expired medical as legal. The requirements are the content; the verdict is derived from them and they stay visible
- Do not answer recency with a current/not-current chip — it must carry the LAPSE DATE, and that is 90 days after the flight supplying the THIRD event, not the newest. Takeoffs and landings lapse independently and the EARLIER one wins (a sector flown as PM lands without taking off). The fortnight before it lapses is the only window in which a pilot can still do something about it
- Do not fail a document that is merely inside its warning window — expired FAILS, warning/critical CAUTION. That is the whole reason a currency carries two thresholds. Meter it against its own `warningDays`, never its full validity, or every document sits near empty for a year and the meter says nothing
- Do not match a forecast breach to a limit row by exact string — `forecastExceedances` appends the regulation ("28-day flight (Reg 107a)") where `calculateCapacity` does not. The match is by PREFIX; exact binds every breach to no row and drops the warning silently
- Do not paint a magnitude with the status ramp. Green/amber/red is RESERVED for requirement state (met / close / not met); role and type hours are quantities with no status. And never let a state be carried by colour alone
- Do not give the SUMMARY page a second layout at a breakpoint — one column at every width, the same blocks in the same order; what a wider panel changes is read by CONTAINER query
- Do not make a second page, or a second calculation, of what was flown — the Summary says every figure in the period AND in all (`experienceOf`); and do not put hours from before this logbook in a period
- Do not re-add a ring for the dashboard's period hours — the one it replaced was metered against a hardcoded 100-hour max, so a week and a year drew the same arc. A ratio needs a real denominator; period block hours have none, so the form is a hero figure (with PROPORTIONAL figures — `tabular-nums` reads loose at display size). Day/night does have one and is drawn
- Do not show the engine classes where only one is flown
- Do not put a number on the dashboard twice: recency / limits / rest / expiries live in the legality panel, and the alerts bell is scoped to import notes — the one alert class the page does not otherwise show
- Do not send the dashboard's flight rows to a full page — they open the flight in the detail panel, because the reader is looking at the period as a whole and navigating away loses it. And gate every dashboard write to the panel on BOTH `isActive` and the pathname being `/`: the dashboard is keep-alive, and the pathname moves a commit before the active-route store, so on its own `isActive` let a navigation away write the ARRIVING page's selection into the dashboard's panel
- Do not order flights anywhere but `lib/utils/flight-sort.ts` — the order must be TOTAL (date, then actual-or-SCHEDULED out time, then departure, then id) or rows move on their own: a new flight sat at the top of the logbook until the next refetch and then jumped, and reading `outTime` alone treated every unflown sector as 00:00 so scheduled flights sank below completed ones on the same day. An optimistic cache write inserts with `insertFlightSorted`, never by prepending
- Do not read a user table for a list, a total or an import match without filtering deleted rows (`isLiveFlight` for flights, `isLiveEntity` for the rest) — a binned row reaching the reconciler silently updates, and so resurrects, something the user deleted. The store's own `getAllX` already filters; go through it rather than hitting the table
- Do not use `RETENTION_MS` for a deletion sweep or `DELETED_RETENTION_MS` for a decision — they are 90 and 30 days and the helpers take the window as an argument precisely so a caller has to say which
- Do not clear a retention stamp (`deletedAt`, `acceptedAt`) by setting it `undefined` — `/api/sync/bulk` `$set`s only the keys the payload carries and `JSON.stringify` drops undefined ones, so the server's stamp survives and the next pull undoes the undo. Write `null` and test with `== null`
- Do not rebuild `normalizeFlightFromServer` as an explicit field allowlist — it must spread the server record first, or every field added since it was written is dropped on the way back down (that is how `entryType`/`isSimulator` were being lost)
- Do not write `?selected=` through the ROUTER (`router.push`/`router.replace`) — use `window.history.pushState`/`replaceState`, which Next keeps `useSearchParams` in step with. A router navigation for a query change asks the server for the route's payload and commits the history entry only when it returns: measured ~1.5s after the tap on the dev server, so a back gesture in that window had nothing to pop and left the section, every flight opened was a server request, and opening a detail needed the network in an offline-first app. A change of PATHNAME still goes through the router
- Do not wire a detail's Back to `setSelectedId(null)` — that closes onto the CURRENT page's list, and a detail opened from another page (a link carrying `?selected=`) must go back to the page it came from. The overlay's Back is `backFromDetail`; a link that opens another page's detail needs nothing more than its `?selected=`
- Do not open a detail with a REPLACE — an explicit open must PUSH, or the system back gesture skips the whole section instead of closing the detail. Decide "is it already open" from the URL, not the stored selection (a section keeps its selection while closed). And do not make the "re-sync `?selected=`" effect unconditional: it runs in the same commit as both the open and the back-clear, and will replace the pushed entry / put the param straight back
- Do not remove `overflow-anchor: none` from the logbook scroller — growing the top spacer is how the floating panels push the list, and scroll anchoring exists to cancel exactly that (it bumps `scrollTop` to keep the view still). With it on, the calendar only pushed the list when it was already scrolled to the top, and the compensating adjustment read as a downward scroll that hid the nav pill
- Do not leave a collapsed panel's content painting — the calendar is mounted at `height: 0` (its natural height must stay measurable); `CalendarPanel` hides its content (`visibility`, so it is still laid out) once the close has finished, and shows it on the commit that opens it
- Do not give the calendar's slide and the list's push separate clocks — both are `PANEL_MS` on the panel curve growing and `EXIT_MS` shrinking, or the panel opens and the list catches up afterwards as a visible second stage. And do not animate the calendar's height again: its box takes its height at once and the calendar slides on a transform
- Do not give the split's panels a floor in CSS `min-width` — the library sizes them in percents, and a CSS floor fights it (and keeps the detail from stowing); the floors are `mainMinPct` / `detailMinPct`, worked out from the container's width. And do not draw the divider's line through the header band (`.split-handle::before`)
- Do not step the dual-month calendar by one month — the panes are a fixed odd|even pair, so a step moves two; stepping by one swaps which side each month is on. The pair only re-anchors when the top flight card leaves it entirely
- Do not reintroduce search CATEGORIES on the logbook, or a search panel under the bar — search is the header's (`HeaderSearch`), the typed text filters live and a query of several words ANDs its words. The old category tabs were a precondition (typing did nothing until one was picked)
- Do not put a Back among a page's actions, or the drawer anywhere but the header's top left on a phone — a Back goes in the leading slot (`useRegisterHeaderBack`), one button there at a time; the bottom bar keeps no drawer on a phone, and no page goes without the header (a drawer that came and went with the deck changed the bar's tab widths and threw the highlight off its tab). And do not let a search control blur before ← or × acts (`keepFocus`, `holdFocus`): the blur closes an empty search and the click then lands on the drawer
- Do not slow the route or overlay transitions back down, scale them or put a stage behind them — a push / pop is a 10% shared axis (`--nav-axis-shift`, `--nav-axis-ease`, 240ms arriving and 180ms leaving — the motion rules) under a ~90ms crossfade, a tab a ~60ms crossfade with the header still; keep the overlay's `DETAIL_POP_MS`, its behind-page timer and the keep-alive `TRANSITION_MS` a little over the CSS durations. Do not draw ours after a back the browser animated (`consumeUAVisualTransition` / `peekUAVisualTransition`). And on a phone do not leave the header behind: it travels with its page (`HeaderSnapshot` first in the header, `takeLeavingHeader`, `[data-shell-header]` animated with the page); a new header child that must not be copied goes AFTER `HeaderSnapshot`
- Do not let flight cards vary in height, and do not put per-row `measureElement` back on the logbook list — the virtualizer corrects the scroll offset when a measured row differs from the estimate, and a programmatic scroll cancels a momentum scroll on touch (that is the "scrolling up stops every row" bug). Keep the optional rows' `min-h`, keep the calibration ONE-SHOT (feeding every row back in is a setState loop that crashes the page), and keep `getItemKey` on the flight id
- Do not inset the app shell by the safe area — the PWA runs edge to edge and content scrolls UNDER the status bar and Android's gesture pill. The insets belong inside each scroller
- Do not move the sidebar, what it pushes or the detail expanding with an animation of its own — `slide()`; and do not place anything on the screen over a panel without following `onSlide` (the scroll thumb stood over the figures after Show Both Panels)
- Do not leave the header's title in place under an open search where the leading slot holds no drawer (`data-no-drawer`, the sidebar open): the ‹ comes where the title starts, and the field does not reach that far
- Do not show an answer a live query has not given for THIS record yet — `useLiveQuery` keeps the last one while its deps change: key the row by the record and say nothing until it answers (`ReportRow` flashed a report time on return legs)
- Do not size the app shell with `100%` or with a measured/compensated height, and do not put a `transform` on `body`. The shell is ONE box — `html, body { margin:0; padding:0; overflow:hidden; height:100dvh }`, switched to `100vh` under `@media (display-mode: standalone)`. Each unit is wrong somewhere and the split is the point: `100%` resolves against the initial containing block, which under `viewport-fit=cover` + `black-translucent` EXCLUDES the area behind the status bar, so the shell lands short of the screen; `100dvh` is wrong at COLD START in an installed iOS app and does not reliably settle (it corrects after a portrait→landscape→portrait rotation), so sizing from it — and far worse, MEASURING the shortfall and compensating — is a feedback loop that made the app visibly vibrate; `100vh` is correct from cold start in standalone (no toolbar, so `vh`/`dvh`/`innerHeight`/`screen.height` converge) but is the LARGE viewport in a browser tab, where it would hide the bottom nav behind the URL bar. This is a display-mode split, not a platform one — it reads the same on iOS and Android. `overflow: hidden` propagates to the viewport and is what keeps the document unscrollable. A `transform` on `body` would make it the containing block for every `position: fixed` element, changing what "fixed" means app-wide (and what `100%` resolves against on those elements) for no gain once the shell is sized right. Safe-area padding stays inside the bottom nav (`bottom: 4px + env(...)`), never on `body`
- Do not derive the sidebar's open height from `window.innerHeight` — use `calc(100% - …)`, which for a fixed element resolves against `body` (its containing block, via the transform above), the compensated shell. The measured version came out taller than the visible page on iPad Safari in portrait and overshot both ends. Subtract BOTH safe-area insets: one morph is top-anchored and the other bottom-anchored, and each still has to clear the other end
- Do not put the chrome offsets on a SCROLL CONTAINER as padding — use the in-flow `h-chrome-top` / `h-chrome-bottom` spacers. WebKit has long dropped a scroll container's `padding-bottom` from its scrollable area, which strands the last row under the nav pill; an in-flow element is always counted. Padding is fine on a content wrapper that is itself inside a scroller
- Do not add `pb-safe` to page content — a scroller gets its bottom clearance ONCE, from `--chrome-bottom` (via `.pb-chrome` / `.h-chrome-bottom`), and that value already carries the inset. Page wrappers used to add `pb-safe` inside a container that had it too, which on iOS meant a dead strip of ~96px plus TWO home-indicator insets at the end of every list — the "the bottom is padded" bug. One clearance per scroller, declared in one place
- Do not hardcode the header offset anywhere — use `--chrome-top` (or `.pt-chrome` / `.h-chrome-top`). It is the bar (`--bar-h`: 4rem on a phone — 10px, the 44px controls, 10px, the Claude app's; 3.25rem from 720px) PLUS the status bar, and a bare rem value is exactly how the logbook's search field ended up sliding under the action buttons once the shell stopped insetting itself. `--chrome-bottom` is the matching bottom clearance (nav pill + gesture bar)
- Do not give the bottom pill, the sidebar's lower end, or a scroller's bottom clearance their own safe-area math — they all derive from `--nav-bottom-offset` (`max(4px, env(safe-area-inset-bottom) - 10px)`: hugs the iOS home indicator, plain 4px on Android/desktop). One number keeps the pill↔sidebar morph endpoints aligned and the scrolled-to-rest last row on the same line; `components/bottom-edge-blur.tsx` adds the progressive blur under that line on iOS standalone only (below the nav in z-order so the sidebar and pill stay sharp)
- Do not leave the cloned pill's `backdrop-filter`s (or `mix-blend-mode` anywhere in the lens subtree) in place during a drag or landing — they re-sample every frame and block layerisation, which is what made the release jank
- Do not re-gate the dashboard's meters / FDP chart behind a deferred-animation flag — the blob is compositor-driven now, so they can animate freely
- Do not turn Recharts' series animation back on (`isAnimationActive` defaults to TRUE on every `Area`/`Bar`/`Line`) — it is a JS rAF loop that commits the whole chart through React every frame: ~120 commits of 430–520 components in the FDP page's first 3s at 4×, and the same again on every zoom and pan step, i.e. through a pinch. A new series takes `isAnimationActive={false}`; the chart's arrival is a compositor fade
- Do not read computed style or layout in an effect that runs on a navigation's commit (`getComputedStyle(x).transform`, a rect) — the arriving page's DOM is still dirty, so the read is a style recalculation of the whole page. The gravity blob's interrupted-move position came from `getComputedStyle` and cost 312ms at 4× on a sidebar tap to FDP; it is computed from the move's own samples and `currentTime` now
- Do not let a keep-alive page listen to a background process's progress while it is hidden — the airports page re-rendered on every 250-row chunk of the seed it had started, while the pilot was on another page. Gate the listener on `usePageActive` as well as on there being something to wait for
- Do not compute the whole period (`experienceOf`) to read one figure off it — the legal page needs only recency, which is `ninetyDayRecency`. And keep `usePilotStatus`'s duty and legality halves in separate memos: one memo rebuilt the duty model (a pass over every duty window) each time an input it never reads landed
- Do not reintroduce a second typeface — Inter is the single app font (`--font-sans` and `--font-mono` both resolve to Inter); use `tabular-nums` for aligned numbers, never a `font-mono` class or a new Google-Fonts `<link>`
- Do not give `register/complete`, `add-passkey`, the callsign change, or the TOTP-reveal routes a path that skips `verifyAuthenticationResponse`/`verifyStepUpAssertion` — the TOTP seed must never be revealed without a fresh passkey step-up
- Do not give `SwipeableCard` action panels horizontal padding — the panel must collapse to 0 width when closed (the left gap comes from `openWidth`/`justify-end`), otherwise a sliver of the action button peeks at the card edge
- Do not draw a line, a border or a shadow between or round the tiles of a menu or form, put a caption inside its group or in capitals, or space groups by less than `space-y-6` — `FormSection` and `row-divider` are the look; and do not give a new page of rows a sheet (`flat`), or a page of cards none
- Do not give inline form inputs a visible box — keep `border-0 bg-transparent dark:bg-transparent shadow-none rounded-none` so they blend with the row (and `md:text-base` so the font doesn't shrink in edit mode)
- Do not hardcode a surface or accent colour, and do not hand-edit the `palette:light` / `palette:dark` blocks in globals.css — colour is generated from a `PaletteSeed` (`lib/theme/palette.ts`), and those blocks are the default palette's output, pinned by `palette.test.ts`. A new preset is a new SEED; a rule about colour goes into the generator, where every preset and every custom palette gets it. Keep every dark half night-adapted (the band ≤ L 0.19 and the ground ≤ 0.23, text never `#fff`), and the band a visible step under the ground (`CHROME_STEP`, ≥ 0.045 — at 0.07 on 0.13 a phone showed one black), do not give a card on a flat page and one on the sheet the same dark tone (`--tile`), check the status inks on `--control` as well as the cards when a surface gets lighter, keep the palette off the status ramp and `--destructive`, and keep a scheduled (unflown) flight in the accent
- Do not fetch anything to choose, edit or restore a palette, and do not apply the stored palette before the preferences row has loaded — the boot script has already painted it from localStorage, and applying the in-memory default first flashes Graphite on every launch

- Do not write hours as a decimal ("71.6h") anywhere — `formatMinutesDisplay`, the pilot's Durations format, for a total and for a row alike
- Do not draw a boxed field in a form — `DateRow`, `TimeRow` (`duration` for a length of time) and `SettingsRow` in a `FormSection`, which takes one header `action` (remove this section)
- Do not hang an inline icon on a text line beside its label — a flex box; the sidebar's glyphs sat 2–3px high on the baseline. And keep a sidebar row at least 40px (`min-h-10`)
- Do not draw an "or" over a rule — two rules with the word between; with nothing opaque under it the rule struck the word through
- Do not say one fact on both ends of a row ("Not Logged TR491 TR491", "Medical expires · Medical") — the second place says what the first does not: the day, how long it is valid
- Do not leave a skeleton up once the ask has failed — "Unavailable"
- Do not let `SettingsRow`'s placeholder take the field's `uppercase`, or size a short code field under its placeholder ("NON", "E.G. WSSL")

**Report import:**
- Do not add back a flight the pilot deleted, or take a sector with uncertain times, without asking — `needsAnswer` / `isAutoApplied` (`plan-summary.ts`) decide for the plan AND the review dialog; do not give the dialog a copy of the rule
- Do not concatenate the two parsers' new crew cards in a cross-hydrated import — each invents a card for a captain it cannot find (the logbook from a truncated name, the schedule from the full one), so the same person got two. `mergeImportPersonnel` keeps the schedule's card, points the logbook's sectors at it, and drops a logbook card nothing uses
- Do not create fleet records only for the flights an import TOUCHED — a sector the report repeated unchanged is never touched, so its aircraft never got one (9 registrations in production). The executor also covers the flights the report repeated unchanged (`skip_identical` / `skip_decided` / `skip_stale_report`)
- Do not give a flight's `pilotFlying`/`pilotRole` or an aircraft's `engineType` a constant default — not in the schema, a normalizer or a form. A missing PF/PM or role is filled from the record's own figures (`lib/utils/flight-evidence.ts`: takeoffs/landings, role times, a simulator, the "Self" seat), the same rule on server and client; a NEW flight starts as Settings › Logging says (`newFlightPilotFlying`, the seat); an engine type the type data cannot classify stays UNKNOWN, because the dashboard then reads it off the DOC 8643 description, where a constant "SEP" would have counted an airliner as a piston single
- Do not write an imported record with a bare `table.put()` — it is a raw Dexie write with NO sync-queue entry behind it, so the row lives only on the device that ran the import. The importers reached for it because their rows already carry the ids the flight rows point at, which rules out `addPersonnel`/`addCurrency`; `putManyWithSync` (`crud-helpers.ts`) is the shape that keeps the id AND enqueues, in one `bulkPut` + one `enqueueMany` rather than 2N round trips. Crew, currencies and discrepancies were all silently local for exactly this reason
- Do not close the import status dialog when an execution finishes — it is the ONLY surface that renders the summary and the error message, and closing it in the `finally` meant every eCrew import ended in silence with the work done and nothing said. `onDone` closes it; a cancel closes it without setting a summary nobody will see
- Do not fan a per-item enrichment leg out with `Promise.allSettled(remaining.map(…))` — that is every unresolved registration or airport at once, each holding an 8s timeout through one proxy route. Go through `pooledForEach` (`shared/pooled-map.ts`); a roster's handful behaves identically and a career's logbook gets a queue instead of a stampede
- Do not let a schedule report be read without it STATING its time reference — `timeReference` defaults to UTC, and eCrew issues the same report in three frames that differ only by the "All times in …" header line, so a Local Base report read as UTC puts every time in the file eight hours out as an auto-applied `update_safe`. Missing line = refuse the import
- Do not refuse a new account's first import for want of a "This is me" card — both reports name their subject (`reportSubjects`), so the import ASKS "Is this you?" as soon as the files are read (before the airport seed) and creates the card from the header on yes: name, crew id, and the seat its rank states (FO → SIC, CPT → PIC).
- Do not import a report without checking WHOSE it is. Both name their subject (`notYours`); nothing was comparing it, so a colleague's PDF wrote their flights into this pilot's logbook as ordinary creates. Refuse only when BOTH crew ids are present and differ — a missing id is an unknown, not a mismatch
- Do not auto-accept an operation whose sector carries `timesUncertain`. It means a LOCAL_STATION row named an airport nothing could resolve, so the offset fell back to zero and the times may be a whole timezone out. `applyDefaultAcceptance` withholds acceptance regardless of kind — a silently wrong time is exactly the change nobody reviews
- Do not feed the reconciler sectors without deduping them (`dedupeSectors`) — a PDF page break that repeats a row pairs the first copy with the stored flight, leaves the second nothing to claim, and turns it into an auto-accepted `create` duplicating the flight matched a line earlier. The key is date + flight number + route + out time, so a genuine repeated-route day keeps all its legs
- Do not scope an import's MATCH pool to the date range the report's header states — eCrew includes the trailing leg of a duty that starts on the last day, so a `01/01 - 31/01` report carries a `01/02` row. Filtering candidates to the stated range left that flight out of the pool, the sector had nothing to pair with, and `create` fired — auto-accepted, so every re-upload added another copy of the same flight. Widen with `flightMatchWindow` (`roster/flight-window.ts`) and keep handing the reconciler the STATED range: its delete pass re-checks `csvDateRange`, which is what stops a spilled sector turning unrelated flights outside the window into deletion proposals
- Do not match an imported sector to a flight by "first unclaimed on this route" — pairing is decided globally in `match-assign.ts` with time as part of the key. The crew logbook report has no flight-number column, so on a repeated-route day the greedy version pairs every leg with the wrong one (see `repeat-route-day.test.ts`)
- Do not parse a report against an unseeded airport table. The bundled `airports.min.json` is otherwise only loaded when an airport LIST mounts, so a pilot who imported straight from the logbook resolved nothing: a Local Base report converted every time to null, dropped every sector as "no parseable OUT time", and offered the matching flights for DELETION. The import calls `ensureAirportDatabase()` first, the schedule parser reads the base AFTER enrichment, and a Local Base report whose base cannot be resolved is REFUSED rather than read
- Do not read the PDF's next-day marker as anything but +1 — it is a bare superscript one set apart by a space (`02:05 ¹`), not the CSV's `⁺¹`. Unrecognised on a DEPARTURE the range never matched and the return leg of every overnight turnaround was dropped
- Do not reclassify the company's OOOI/scheduled/block times as CRITICAL — they are the record of when the aircraft moved and apply without asking. Conversely do not make `pilotFlying`/`pilotRole`/day-night TO-LDG safe: they are the pilot's own account, and every difference is kept as a `Discrepancy` for the licence record
- Do not skip `detectEditReasons` before classification — it is what protects a signed/remarked/manually-overridden flight regardless of which fields changed
- Do not dedupe simulator sessions on `date|simSessionCode` alone — recognition must stay structural (no route, no registration), or sims written by an older build duplicate on every import
- Do not read `FlightLog.entryType` directly — go through `getEntryType()`, and write through `entryTypePatch()` so the legacy `isSimulator` flag stays in step for the dashboard and FDP pipeline
- Do not count a positioning sector anywhere hours, landings or sectors are counted — read the entry through `isOperatedFlight` / `isPositioningEntry`, never `!isSimulator`. It is duty (keep its OUT/IN in the duty window) and nothing else
- Do not let solo time on a two-pilot type pass silently, and do not zero it either — `soloConflict` flags it in the form; the figure is the pilot's to correct. And keep solo auto-fill OFF by default: a record cannot see passengers
- Do not seat crew from an eCrew report by "first CPT, first FO" — the PIC seat is the commander, the SIC seat is this pilot when they are one of the FOs, and every other pilot is a relief pilot (`deriveSectorCrew`)
- Do not name EASA in Settings or a helper until its wording is verified (`available: false`), and do not add a CAAS name that Appendix B does not give without marking it unconfirmed
- Do not hardcode an hour category's name — the flight form, Auto-fill, the dashboard and the import card all read `TIME_CATEGORIES` (`lib/utils/logbook-rules.ts`) through the pilot's chosen rules. And do not hide a category's figure because the rules or an Auto-fill switch say so: a category the rules do not keep is still shown once it holds time
- Do not resolve the pilot's PF convention without the flight's DATE — `pfRoleFrom` is the PICUS check-out, and a flown leg before it is SIC. And do not let an import apply a `pilotRole` change whose `pilotFlying` half was withheld or declined: the role follows the PF the flight ends up with (`settledRole`), or a PM leg is logged PICUS
- Do not take an eCrew report's day/night takeoff and landing split as fact — audited against a real year it disagrees with the sun on 86 of 283 events (a "day" landing with the sun 78° down). The sun's answer is applied to creates (`suggested*` in `hydrateFlightFromSector`) as it already was to updates, and a PF sector carries BOTH a takeoff and a landing even where the report recorded only one (`suggestToLdg`)
- Do not read an OFF or ON on the flight's own date when it is earlier in the day than OUT — the flight is keyed on OUT's UTC date, so it is the NEXT day (`instantOnFlight`; pass `outTime` to `calculateTakeoffsLandings`). And civil twilight is GEOMETRIC: the sun's centre 6° below the horizon with no refraction term, which moved every dusk ~13 seconds and called a −6.02° takeoff "day"
- Do not parse a UTC offset as an integer — `GMT+05:30` is 5.5. `getAirportTimeInfo` read the hours only, so every Indian airport was stored as UTC+5 on its flights, half an hour out for the FDP calculator's local report time and anything else reading local time. `offsetHoursFromName` (`lib/utils/tz-format.ts`) is the one parser, `getAirportTimeInfo(tz, at)` takes the flight's instant where DST could differ, and `repairFlightTimezones` puts stored offsets right once per launch through `updateFlight`
- Do not leave a simulator's pins on an entry that becomes a FLIGHT — a sim pins `simulatedInstrumentTime` and its 00:00 `nightTime`, and carried into a flight the night pin holds night at zero through every recalculation (four production flights carried them). `withoutSimulatorPins` drops both on the switch, keeping a night pin only when it holds a real figure
- Do not let a simulator's duration reach `blockTime` — it belongs in `simulatedInstrumentTime`, which is what keeps sims out of flight-hour totals — and do not let any RECALCULATION put it there. `recalculateFlightFields` returns `simulatorRepairPatch` for a simulator instead of deriving anything, and the flight form's `calculatedFields` returns zeros for one; both used to compute a block time from the session's OUT/IN and a role time from that block. Production carried seven sessions at 4–6h of block and two at 4h of SIC from exactly that (the form on every open, the roster import's `postWriteRecalculate`). `repairSimulatorEntries` puts such rows right once per launch, AFTER the initial sync and through `updateFlight`, so the fix is an ordinary field patch every device pulls — never correct synced data by writing to MongoDB directly, which skips the sequence the devices pull from

**LogTen Pro migration:**
- Do not route a LogTen migration through `reconcileRoster` — that reconciler rewrites flight numbers into the `TR…` house style and files everything else as `skip_non_airline`, which is right for one airline's recurring roster and wrong for a career's logbook. The migration has its own three ops (`create` / `skip_duplicate` / `update_fill`), and `update_fill` writes only fields the existing record leaves BLANK
- Do not address a LogTen column by index — the Flights tab is ~280 columns whose set depends on which fields the user enabled, and LogTen ships two naming styles. Go through `header-map.ts`'s aliases, and keep the duplicate-label suffixing (`notes#2`) — the Aircraft export really does have two "Notes" columns
- Do not assume a LogTen export's clock times are UTC. It carries no marker and exports whatever the app was set to display; `detectTimeReference` votes across the file's cross-timezone sectors, and when it comes back `assumed` the pilot has to be asked before anything is written. Converting a local time must move the DATE too when it wraps — the app keys a flight on the UTC date of its out time
- Do not let the migration recompute what LogTen already recorded — set the matching `manualOverrides` flag for every field the file populated (`preserveSourceValues`), or first save silently restates totals the pilot has already certified. Only a NON-ZERO day/night TO/LDG count is pinned; a blank means LogTen didn't record the split and the sun calculation is the better answer
- Do not recognise a LogTen simulator from `flight_simulator` or `flight_type` — the first is blank on the sim row of a real export and the second is an unlabelled enum index. It is structural (no registration, no route), the same rule as everywhere else, and the executor must skip the recalculation pass for sims or the recomputed block time reaches flight-hour totals
- Do not store a LogTen registration as the file spelled it once the lookup has resolved it — `9VSKU`, `9vnca` and `9V NCA` all mean the record the chain returned, and its punctuation is what the app stores. A flight card reading "9VSKU, A21N" beside an aircraft list reading "9V-SKU, A388" is two different aeroplanes as far as the reader can tell. A resolved lookup outranks the file on the TYPE too (`preferFileType` is the escape hatch for a re-issued registration)
- Do not let a `bulkGet` be the whole registration lookup — it matches the primary key exactly, so a dashless input never finds a dashed stored key, which is the common case for a migrated logbook. Keep the normalized fallback over the table's primary keys (`matchRegistrationKeys`), and keep it gated on the keys that actually missed
- Do not let a soft-deleted reference aircraft answer a lookup — it reads as a live local hit, so the entry stays invisible in the list AND the enrichment chain never asks the network for it again. That is what made a deleted aircraft impossible to re-import
- Do not break either half of the aircraft loop: an unresolvable tail is seeded into the reference DB so a later flight import finds it locally, and a fleet import back-tags flights that have a registration and no type
- Do not write a migrated pilot's own name into a crew seat — the app's convention is `"Self"` (what `deriveSectorCrew` writes on every eCrew import, and what the flight card renders verbatim). Their own name in the seat reads as though somebody else was flying
- Do not make `values.ts` throw. A corrupt cell degrades to a blank and the row parser decides whether that is fatal — that is what stops one bad line taking down a 4,000-flight migration. Keep `toDuration` and `toClock` separate too: a duration may exceed 24h, a clock time may not, and a four-figure totals row wrapping into a plausible departure time is a silent error

**Formatting & chrome:**
- Do not build a date with `toLocaleDateString` or an `Intl.DateTimeFormat` of your own — every day a pilot reads is `formatDay` / `formatDayAt` / `useStamp` (`Fri, 27 Nov 26`), with parts dropped where there is no room, never reordered. Month-first crept back in one page at a time, through `en-US` formatters and the device locale
- Do not drop the year of a past day because the last one flown was recent — `formatYMDShort`; and do not call twelve months "this year"
- Do not format a clock time with `formatHHMMDisplay` — that is for durations (which always keep their colon). A point in time goes through `shownClock` / `formatInstant`; `formatClockDisplay` is only for a clock already settled (a UTC column, a wheel)
- Do not print a stored time with a "Z" typed after it, or a flight's stored `date` as the day it was flown — `shownClock`, `shownDay`; the two together, or a local 0140 stands under the day before
- Do not use a flat `bg-black/50` for a modal overlay — use `MODAL_SCRIM`; black at 50% is invisible over a dark app and turns the light theme into grey mush
- Do not add the sidebar's floating-strip treatment to only one morph — `DesktopPillMorph` and `MobilePillMorph` must both float the toggle/sync strip over the nav with `topInset`, or the scroll-under silently works on desktop and not on a phone. And keep the dissolve mask on the blob overlay as well as the nav (on the OUTER, untranslated element), or the blob stays solid in a band where its own row has faded out
- Do not re-enable the native scrollbar on an app scroller — iOS draws its indicator across the scroller's whole box, i.e. from the screen edge over the status bar. Scrollers carry `scrollbar-hide` + `components/ui/scroll-indicator.tsx` as the FIRST CHILD; it draws the same affordance inset to `--chrome-top` / `--nav-bottom-offset`, so it starts below the action buttons like a native scroll view's `scrollIndicatorInsets` while content still scrolls under the chrome. At either end it must **compress against the end of its track**, not ride the rubber-band: progress is clamped so the thumb is already parked, and the overscroll distance squashes it (asymptotically, so a hard fling never collapses it to nothing)
- Do not cache the scroll indicator's scroller box behind a ResizeObserver alone — opening the sidebar SLIDES the main panel across without resizing it (`0..360` → `199..559`), so no observer fires and the thumb stays at the closed layout's right edge, drawing a grey rule down the middle of the flight cards. Re-read the box in the update
- Do not rely on an overlay's event blocking alone to keep cards still — while a menu is open `SwipeableCard` sets `pointer-events: none` on its root and drops `drag` (`lib/utils/menu-lock.ts`). Intercepting events only covers the events you thought of, in the order an engine happens to send them; removing the row as a hit-test target covers all of them, and the touch still reaches the scroller behind it so the list keeps scrolling. The lock is a COUNTED hold (`setMenuOpen(true)` takes one, `false` releases one): with a single flag, whichever overlay's cleanup ran last decided the answer, so a menu closing as another opened could unlock the rows under the one still up
- Do not move the scroll indicator's thumb back INSIDE the scroller — it is a `position: fixed` element in `document.body`, placed against the scroller's cached box. It lived on a sticky anchor inside the scroller once, with its drift measured and cancelled per frame: that pinned correctly while a finger dragged, but the rubber-band RELEASE is compositor-animated and the correction runs on the main thread from coalesced scroll events, so the track visibly snapped back with the bounce. Nothing inside the scroller can win that race. The zero-height sticky marker that remains is only a rubber-band **sensor** (its drift is the bounce distance for engines that clamp `scrollTop`) and is read at the TOP only — at the bottom it stays pinned, so measuring there returns the whole scrolled distance and collapses the thumb
- Do not let the logbook's first card butt against the chrome, or start it lower than any other page — `LIST_TOP_GAP` is `--content-top-gap` (16px) under the band (a large title sits closer, 3px under it, as the Claude app's). It is DROPPED while the search or the calendar is open: that panel's own bottom edge is the separation there, and the gap read as slack hanging off the calendar (measured: first card at 415, exactly the calendar's bottom)
- Do not give a page's content its own bottom padding on top of the shared clearance — one clearance per scroller, from `--chrome-bottom` (`.pb-chrome` / `.h-chrome-bottom`), and a card list's per-row gap belongs on the row's TOP (`pt-0.5`), never its bottom. A trailing per-row gap stacks on the spacer and lands that panel's last row lower than every other panel's (the logbook, aircraft, airports and crew lists each had one; the logbook's 8px is subtracted from its spacer because its wrapper padding can't move)
- Do not let ANY scroller chain its overscroll to the document — every app scroller carries `overscroll-contain`, so a flick that reaches the end of a list can never reach the page. Together with the clipped shell above that is what removed the "free play" where a page with nothing to scroll still moved and carried the fixed action buttons off screen. Verified by sampling `scrollHeight − clientHeight` on the document continuously through load: 0 on every route, in both axes
- Do not bleed a row past the panel edge with a hardcoded `-mx-*` — use `.-mx-panel`, the negative of `--panel-gutter`. A `-mx-4` against the 12px gutter pushed the chip strip 4px past both edges, which is horizontal overflow the root no longer clips (that was the left/right jiggle on currencies and discrepancies)
- Do not pick a `px-*` by hand for a panel's content wrapper — use `.px-panel` (`--panel-gutter`). The logbook and flight form were at 8px, the sidebar at 12px and the reference/settings pages at 16px, so the three panels visibly disagreed at their edges
- Do not conflate the two bottom numbers: **content** clears the home indicator by the FULL inset (`--content-bottom-inset`, which `--chrome-bottom` is built from — the platform convention), while the **nav pill and the sidebar** hug it with the tighter `--nav-bottom-offset`. The pill is a floating control that is meant to sit close, and the sidebar runs down the side where the indicator never reaches it; giving content the nav's offset tucks the last row under the indicator
- Do not name only the anchor month while the calendar is showing two — the header and the month picker both cover the pair
- Do not send the flight form back to its top when another flight opens — the depth CARRIES from flight to flight (the owner's feedback, Nov 2026: "allows easy comparison between flights"), on a phone's re-mount (the saved offset) and under a desktop's mounted form alike. Only a flight created in the last minute (`FRESH_FLIGHT_MS` — a new one, a Next Leg, a Return) starts at its top, because it is filled from the top. And offer no "USE" while the block is 0:00: a column of "USE 0:00" down an unflown sector offers to copy a zero
- Do not put a padded `CardContent` in a bare `Card` — the shadcn `Card` carries `py-6 gap-6` of its own, so the two stacked: the currency, discrepancy and duty cards each had ~24px of empty band above their header and below their last line, and every `EmptyState` sat in 72px of top padding. A card whose content brings its own padding takes `py-0 gap-0`
- Do not turn the currencies page back into a card per currency or put filter chips over it — it is ONE grouped list (`CurrencyCard` is a row), "Needs Attention" then "Current", soonest first, and a pilot's ten documents fit one phone screen (measured: 0px overflow at 390×844 and 360×780). A card each was ~210px and five screens of scrolling to learn what runs out next. Thresholds, notes and the auto-update switch are settings OF a currency and live in its editor; past a year the figure is years ("7.9y"), not "2888d". The code under the name is shown only when it says something the name does not (`describesMoreThanCode`, `lib/utils/string.ts` — the dashboard's rule): "Passport / PASSPORT" and "CRM / CRM" were the same word twice
- Do not let a `useBackDismiss` overlay close on a popstate that was not its own — every listener hears every pop, so a date picker opened OVER a form sheet closed the sheet too when it saved. Each marker entry carries `__overlayId`, and a listener whose entry is still the current one ignores the pop
- Do not vertically CENTRE the login form — centred, every step's different card height moved the brand and the card, and on a short phone iOS panned the page to lift a centred field above the keyboard. It is anchored at `clamp(1rem, 12vh, 7rem)` (`vh`: the large viewport, which a toolbar does not change), compact under 500px of height, over a FIXED, still background (the Ken Burns zoom read as the page moving)
- Do not let a Flight Deck read keyed by the duty answer NOTHING while a duty it has shown before is chosen again — answer from what was read (`peekAirport` / `readAirportsByIcao`, the weather's per-station `seen`, airport info and runways from the device in the same render, the near list per destination `nearSeen`, briefings and aircraft records per id), and let the read only fill what was never read. Waiting on the read blanked every city, name, local time and Near row for a frame or two per duty crossed (the owner, Dec 2026). And never fall back to the PREVIOUS key's answer (`keepPreviousData`): it belongs to other airports. A row whose answer is still out holds its place (`nearPending`)
- Do not draw the Flight Deck's first frame from a typical cell when the screen has been measured before — `keptDeckBox` (per `screen.width × height`) seeds the first render; from the guess, the tiles jumped 4px up on a cold start
- Do not answer "loading" for a key that will never be asked — a data hook whose key is `null` because its input is missing (`useBriefing` with no id) returns its EMPTY answer, or the page spins for ever (`/briefing` opened bare did)
- Do not recompute or reformat a figure on the way OUT of the app — the CSV export writes what is stored, named through `TIME_CATEGORIES`; and keep it oldest first, UTC, and formula-safe (`csvCell`)
- Do not leave dead code to rot: a dead-code scan (`npx knip`) plus `tsc --noUnusedLocals` found ~2,150 lines nothing reached (Dec 2026). A store function, hook or barrel export nobody imports is deleted, not kept "in case"
- Do not ship an image at more pixels than the largest screen it fills — images are `unoptimized`, so the file served IS the file decoded; the login background was a 4600px JPEG (1.25MB, ~57MB decoded) and is a 3000px WebP (174KB)
- Do not write "..." in anything a pilot reads — "…", as the app's other 60-odd status lines; and a stored route is shown with en dashes (`WSSS–WIII`), as every page writes one
- Do not hand-roll a form dialog — a form for a record chosen from a LIST opens in the detail panel (`DetailFormPanel`); the `RegionSheet` shell went unused once every form had moved there and is gone (Dec 2026), and the signature pad keeps only its bounds (`useContentRegionStyle`, `components/ui/region-sheet.tsx`). A choice among a few answers is a checked LIST, not a dropdown. The currency form was a centred modal of boxed inputs with a full-width button and read as a different app. Mount the form only while open and key it on the record, so `useState` initialisers seed it — never a reset effect
- Do not clear the header's action buttons unconditionally on cleanup — `useRegisterActions` clears only what THIS page put there (`current === own ? null : current`). A keep-alive page learns it is inactive from the route store AFTER the commit that mounted the next page, whose layout effect has already registered its own buttons, so an unconditional `set(null)` wiped them: currencies, discrepancies and FDP came up with an empty header when arrived at from the logbook (once their code was prefetched), and with a full one from any ordinary page
- Do not show "Something went wrong" for a chunk that will not load — that is the previous deploy's HTML asking for code the new deploy no longer serves (navigations are cache-first). `ErrorScreen` (every error boundary) recognises it (`isChunkLoadError`), drops the route's stale page from the worker's cache (`PAGE_CACHE_PREFIX` — the worker's own name, pinned by a test: after the caches were renamed it dropped nothing) and reloads ONCE, guarded by `sessionStorage` so a genuinely missing chunk cannot loop. `app/global-error.tsx`, the root's own, does the same
- Do not let the wheel picker emit a value before its settle lands, and do not let a zero-length settle stop between rows — the library (`@ncdai/react-wheel-picker`, `patches/`) truncated the index on both paths, so releasing between 09 and 10 always took 09 and a controlled picker's own value change cancelled the settle on every release. A release held still (>100ms since the last move) has no fling and settles to the NEAREST row. And do not let it refuse a touch that is not `cancelable` — WebKit sends one where it has not routed the region's listeners synchronously, and the calendar's wheels then did not move at all on an iPhone; the patch drags regardless and the wheel is `touch-action: none`. The patch is part of webpack's cache key (`PATCHES_FINGERPRINT` in `next.config.mjs`): webpack re-reads `node_modules` only on a version change and a patch keeps the version, so a restored `.next/cache` shipped the unpatched module. A new patch goes through `pnpm patch`, with `patchedDependencies` in `package.json` (not `pnpm-workspace.yaml`) and only the patch lines changed in the lockfile
- Do not make the wheel's highlight row translucent — the wheel draws the selected value twice (small and rotated, then bold in the highlight), and a translucent strip showed both. `.wheel-fill` (globals.css) is opaque, on the bar AND each wheel's row (`wheelClassNames`). It is a CSS class rather than an arbitrary `bg-[color-mix(…)]`: Tailwind generated nothing for that one
- Do not give a full-surface overlay `inset-0` on desktop — the sidebar and the nav pill draw above it, so it ends up BEHIND them with its top unreachable (that was the signature pad on iPad). Take the content region: `--chrome-top`/`--chrome-bottom`, plus `SIDEBAR_WIDTH_PX` on the left only while the sidebar is PUSHING (below 1120 it overlays full-width panels and the region has not moved). Mobile keeps `inset-0` — there the dialog is above the bottom nav and the viewport IS the region
- Do not redeclare the sidebar's width — it is `SIDEBAR_WIDTH_PX` in `lib/layout/panel-widths.ts`, part of the same budget as the panel widths (1180 − 199 − 1 = 980 on iPad Air 5 landscape). It had drifted into three separate copies
- Do not hardcode the panel widths — they live in `lib/layout/panel-widths.ts` and are a single budget. `DUAL_MONTH_PX` is 600 rather than 620 because 620 + 360 detail is EXACTLY the space iPad Air 5 landscape has with the sidebar open, so it fit with zero slack and any rounding took the dual-month toggle away on the owner's device
- Do not let the calendar's HEIGHT depend on its width — the rows are a fixed height, which is what lets a single month (`SINGLE_PANE_PX`) be wider than a dual pane (`MONTH_PANE_PX`) without the width toggle resizing the calendar under the flight list. Give both modes the one header row (a per-pane caption was 12px of difference), and keep a cap in the split layout: uncapped, a single month stretched across the wide panel for the frames before the dual-month switch caught up
- Do not thin the rim by dropping the conic's FLANKS — iOS's controls have a hairline you can see ALL THE WAY ROUND, and at flanks of ~0.05 three-quarters of the perimeter had none. Keep the lobes concentrated (that is what reads as light on a curve) and the flanks around 0.22; the ring's WIDTH (`--softness`, and `.Highlight`'s padding with it) is the separate knob, and it is only free to be fine BECAUSE the flanks hold the continuity
- Do not go back to ONE image input for the camera button — Android 14+ answers `accept="image/*"` with its Photo Picker, which has no camera. Two inputs (one `capture="environment"`), chosen from `PhotoSourceMenu`, whose rows are `<label>`s so the picker opens inside the tap (iOS refuses a file input opened outside the gesture)
- Do not put `themeColor` back in the layout's `viewport` export, and do not sync the status bar from an effect keyed on `resolvedTheme` — Next re-renders the static tags on every client navigation (the bar went dark again on the second page), and the effect runs before next-themes sets the class (the bar lagged a launch behind). The boot script owns the tag and follows the class
- Do not leave a page without a title (the logbook aside, whose calendar hangs from the bar) — a page passes `title` to `PageContainer` — one laid out to the height (the Flight Deck) with `fill` too, so its title still slides into the bar like every other page's (a title standing in the bar alone, `useBarTitle`, is gone). And anything that hangs from the bar over a large title (the Summary's calendar) holds the title docked while it is open (`holdTitleDocked`), as the header search does
- Do not snap a panel's title while a finger is on the panel, and do not move it on its own clock — it FOLLOWS THE SCROLL (`components/header-title.tsx`, the owner, Dec 2026: "when touch not end yet I should not snap … When still scrolling it should follow path normally"): a copy over the heading (which goes transparent, so a screen reader still reads it) is tied to the scroll (`flyOnScroll`) along `pathAt` — measured off the owner's videos of the Claude app: UP evenly with the scroll, ACROSS on an ease-out cubic of the same progress (`across`), SMALLER on an ease-out square, behind it (`shrunk`), so it goes out to the right first and then up into the bar — shrinking to 17px at the start of the bar's title cell, scaled about its top-left. Only at REST (no finger, no scroll for `SETTLE_IDLE_MS`) does a title left part of the way settle, by SCROLLING the panel (`animateScrollTop`, `SETTLE_MS`): into the bar when MORE THAN HALF of it is in the header area (`overHalfIn` — its middle above the bar's foot; the owner's rule), else back into the page. Its progress runs over the scroll at which the SHEET meets the band (`.page-sheet`), not the title's own rise. Measure from LAYOUT offsets (`offsetIn`), never a rect. Keep the copy above the leading button (`z-[2]`), and give the content exactly the room for the title to dock (`data-title-room`, `fitRoom`: the panel plus the dock distance) — no free play past it. The flight form's route row keeps the old "fade" mode
- Do not write to ANOTHER record from a form control before Save — the crew card's "This is Me" switch un-flagged the current self card in the database the moment it moved, untouched by Cancel, so a stray flip left the logbook with no self card. The form changes; `handleSave` clears the other flags when it commits
- Do not let a select show blank for a stored value it has no option for — the currency Type row read empty for any company code an import brought in. Offer the record's own value as an option (`typeOptions`); mapping it to "Custom" would rewrite the stored code on the next save
- Do not use a native `<select>` (laid over a row or bare) or a Radix Select for a choice — it is `ChoicePicker`/`OptionMenu`, the app's own menu on the glass face. The platform's control is a different thing on every device and like nothing else in the app. And give the trigger the whole row, never a corner of it
- Do not draw a calendar day as a bare number with a dot, or give a page a calendar of its own — every calendar is `LogbookCalendar`'s bar grid, fed by `useCalendarSpans` and governed by its own Duties switch. Keep a flight without its designator ("248 WMKP", condensed by `text-fit.ts`, never a second typeface), a return pair ONE bar ("248/9 WMKP"), a second line ("248/9" over "WMKP") only where the lane under it is empty, a day's one-line airports kept or dropped together, three lanes a day, every item a tinted bar (bare text ran together) with a flown flight, a simulator and a standby FILLED and every other duty a quiet tint (the flying is what the calendar is for), today a top rule and the chosen day an ink outline above the bars (never a circle), a midnight crossover on HALF of each day, a run of all-day duties ONE bar, and SIX rows of one fixed height in every month
- Do not group a run of duty days anywhere but `groupDutyRuns` — the calendar and the list each had their own rule, so a day off with a window was "all day" on its card and a half-day bar on the calendar, and two codes sharing a description were one bar but two cards. And do not let the schedule parser give a day off or leave a window: converted to UTC, a Local Base 00:00–23:59 LOFF moved to the previous day
- Do not split the duties control back into two switches, and do not put a duties button back in the logbook header — it is ONE three-state menu in the calendar's header (`useDutiesView`), default On Calendar
- Do not paint a calendar bar translucent (`bg-x/20`, `opacity`) or fill another month's days solid — what is ON the glass is solid (`color-mix` into `--on-surface`), and another month's days are a translucent shade the glass shows through. And do not inset the grid from the glass: it runs edge to edge and takes the glass's bottom corners
- Do not store a duty period as one record or edit a run day by day — the roster keeps one entry per day (imports, re-import matching, derived ids and para 5 all depend on it), and a run is edited as a PERIOD through `planDutyPeriod`, with its days listed for a one-day change
- Do not bring back a separate roster page or a List | Roster switch — the roster is the logbook list with its Duties on (`buildLogbookRows`, `useListDuties` — the calendar's switch is its own), one + adds either kind, and a stored "roster" tab goes through `normaliseNavTabs`. A duty card must stay the flight card's exact height (`DutyCardBody` mirrors `FlightCardBody`'s fixed line boxes), or the virtualised list starts correcting its scroll
- Do not bring back the month-capsule grid or a year stepper in the calendar's month/year picker — it is two wheels, live, closed by the date selector; and in the dual layout it takes the RIGHT pane with the month being chosen still drawn on the left. Keep `WHEEL_ITEM_PX` small enough that the wheel fits a dual pane's grid, or the panel grows (or clips) when it opens
- Do not cap a date wheel's past at a few years — a pilot back-filling a paper logbook enters flights from decades ago; the default is 70
- Do not make "Add Crew" open the crew picker directly, and do not lay an additional crew member out differently from the PIC/SIC rows — role on the LEFT (the menu), name on the RIGHT (the picker, for THAT row), a swipe to clear. The pick carries the row's role and index (`additionalCrewField`); address rows by index, never by crew-card id
- Do not fix the tab bar at four tabs, or edit it as a list — it carries TWO to FOUR (`normaliseNavTabs`, `MIN_NAV_TABS`/`MAX_NAV_TABS`; a stored Roster tab still hands its slot on so an old bar keeps its size), chosen from the sidebar's destinations (`NAV_TAB_CHOICES` — FDP and Bin included) in `components/nav-tab-config.ts`, the one table the nav and Settings both read. Settings › Navigation (`NavBarEditor`) is a COPY of the bar the device shows — the bottom bar on a phone, the top pill where the nav sits at the top (`useDesktopPill`) — whose tabs are dragged sideways to reorder, with a × each (down to two) and the rest as chips to add (up to four)
- Do not size the phone's bottom bar to its tabs, or let it run the full width of a tablet — it is `MOBILE_PILL_WIDTH`, the screen less the panel gutter and 12px more each side (the same proportion of every phone), capped at 25rem so an iPad in portrait keeps a bar rather than a slab. The tabs are EQUAL columns (`grid-flow-col`: `minmax(0, 1fr)` in the fixed-width bar, `1fr` — the widest label — in the desktop pill, whose width is its content), so every tab and the highlight that slides between them is one width and the labels are evenly spaced; sized to their labels, "Dashboard" carried a wider highlight than "Crew". A label too long for its column truncates (an iPad Split View window of 320). The bar's HEIGHT is not scaled: an iPad window at "iPhone size" draws CSS px at ~132 px/inch against a phone's ~150–160, so everything there is physically ~20% larger — that is the device, and sizing per platform would break the one-look rule
- Do not put per-row `measureElement` on ANY virtualised list of same-height rows (airports, aircraft, crew, logbook) — calibrate once with `useCalibratedRowHeight`, and keep the card one height by construction (truncate, reserve empty lines). And never pass `useVirtualizer` an inline `getItemKey`: its measurements are memoised on that function's identity, so a new arrow per render rebuilds every row's position on every scroll-driven render (29k rows on the airports list)
- Do not rewrite or shorten any of a pilot's note because of its runway, or hide a line where it cannot be told whose it is — read for one runway a note shows that runway's lines and every runway's, WHOLE where the runway is not in it, and all of it opens to edit
- Do not offer a waypoint's own frequency to a route flown the other way: it is the sector being left (`frequencyElsewhere`)
- Do not read a flight with no brief yet off an old bulletin where a newer one covers both its airports (`freshBulletin`), or show one without whose it is
- Do not copy a note from another route, or put its designator right against the OFP, by yourself — offer it, and say what the OFP has
- Do not put a column to type the OFP's procedures in back beside the pilot's notes, or put the notes in half a row
- Do not show a borrowed brief's runway, SID, route or bulletin without the flight it is from, or say "nothing" off a bulletin that is not this flight's
- Do not read an OFP's SID or STAR name raw — `procedureNamed` to match by, `procedureText` to show ("DCT" is none filed)
- Do not write a date beside times on another clock: the Flight Deck's leg takes its day from its OUT on the display clock (`displayDayKey`) — "26 DEC" over "06:50 AM" was the 27th at Changi
- Do not take `relative` off the detail's share of the header (`data-detail-region`), or place anything of its title against the row: the slide back gives that share a transform, which makes it the title's `offsetParent` for as long as it lasts, and the title measured then landed on the LIST's own title ("NOTAMs" over "TR134 WSSS–ZLXY", the owner's iPad, 28 Dec 2026)
- Do not call shut what is open as the flight is due there, or read an en-route airport over the whole flight (`partly`, `enrouteWindow`); and do not say a runway at an airport is shut without asking whether any is left
- Do not read a nav log line by how many digits its MSA has
- Do not lay the main panel out again while the detail is expanded over it, or draw anything portalled over the main panel then (`useIsDetailWide`)
- Do not take a new way of writing a runway's closure without reading, in the real packages, every line it adds: a condition ("WHEN RWY … UNAVAILABLE") reads like one
- Do not narrow `ASSET_RE` in sw.js, or store a page or shell but through `storePage`; and do not call `import("unpdf")` anywhere but `loadPdfReader`
- Do not put a flight's end back on several pages, or its procedures back under F-PLN — Departure and Arrival hold them
- Do not colour a whole answer by its worst part: the headline and each part have a tone of their own
- Do not show a note as a text box until it is tapped, focus it outside the tap, or close it on the press that leaves it; and do not draw a note's words from anything but slices of its text
- Do not take an emptied note's Undo off the record alone — the field shows it again too
- Do not empty a note (or take a frequency off) without an Undo, and do not fill a frequency or a designator from another route unasked — offer it, and name the route
- Do not rewrite a stored note to tidy it; `cleanPaste` is for what is being pasted
- Do not let a drag inside the note being typed turn the Flight Deck card's page (`pager.tsx`), or an Escape there close the card
- Do not hand SWR a `Map` or a `Set` as a fetcher's answer — its default compare (`dequal/lite`) sees no keys on one and calls any two equal, so a re-read after a write is dropped as "unchanged" (a flagged NOTAM stayed unflagged until a reload). Fetch an array or a plain object and index it in a `useMemo` (`useNotamRegister`)
- Do not take a briefing's section by the first title found — the PDF can hold two plans; `latestOf` (and never an older plan's OptiClimb)
- Do not import a briefing over one already held without saying what changed (`reviseBriefing`) and which OFP is now held, or let an older plan replace a newer one — silence reads as "nothing changed", an aircraft change included. 
- Do not drop a NOTAM line for looking like a header anywhere but directly under its number line (`headerLength`), and do not cut its title at a printed line — `notam-text.test.ts` checks every word of four packages is shown
- Do not strip "RWY04/22" out of a NOTAM's key as if it were a NOTAM number — two runways' closures became one
- Do not ship a setting, a menu item or a choice nothing reads — grep for its reader before adding or keeping one; what the app does not let the pilot choose is SAID (Company Rules › Regulation), not offered
- Do not write 60 or 30 minutes (or `PRE_FLIGHT_CHECK_MIN` / `POST_FLIGHT_CHECK_MIN`) into a duty calculation — `checkTimesOf` by the duty's date, or the `DutyPeriod`'s own `preFlightMin` / `postFlightMin`; the constants are the regulation's minimum and the default. And do not apply a company change to duties before its date
- Do not change the engine warm-up remarks' standard words but from the manual's page, or narrow them to the neo unasked (the page does not)
- Do not offer a regulation the FDP calculator does not apply whole — its tables, rest and definitions are CAAS's; a set of hour limits is not a regulation
- Do not resolve an import note as "schedule" without writing its value to the flight (`applyNoteValue`), and never onto a signed or locked one
- Do not show, print, search or judge a flight's `remarks` raw — `pilotRemarks`; and never strip the bookkeeping from the stored record (some of them are signed)
- Do not put a flight's rows back on a simulator entry (route, report, schedule, PF, role) — only where it holds one; and do not read its stored offset of 0 as its local time
- Do not look for a word under four letters inside a place's name, or match a search tag by `includes`; and do not put the count back inside the search field
- Do not show what the pilot noted about a person on the Flight Deck — it is on their crew card
- Do not say every entry matches a report before one has been read
- Do not read a flight's stored `dayTime` for a total — it is the block less the night
- Do not print INIT B's RTE RSV percentage off the OFP's "5% CONT" where the 200kg minimum applied (`reservePct`)
- Do not write a clock on the Flight Deck with a `clockSeparator` and a "Z" — pass `brief.clock`; and do not print a raw `pilotRole`: `roleLabel`
- Do not take INIT B's EXTRA from the OFP's "EXTRA FUEL" line (the captain's, blank until ordered) — `fuelPlan` works it out as the FMS does
- Do not say an airport's weather is clear when its TAF does not cover the flight's time there, a NOTAM clear when its schedule was not read, or the fuel weighed against a forecast that is not in — each says which it is
- Do not tell the pilot how long to idle beyond their manual's remark as it stands in Settings, or that the fuel is legal — the app gives how long the engines have been off, which side of the pilot's line that is, and what the block reaches; the numbers that decide are the FCOM's and the company's
- Do not let the picked NOTAMs stand in for the bulletin — it is under them, whole; and do not add a kind to the pick without running it over the real packages (taxiways and cranes made it another bulletin)
- Do not put the pilot's own block or ZFW on INIT B without saying so beside the OFP's
- Do not key a NOTAM by its number or its dates, or let an import write its flag — the register is keyed on what it SAYS where (`notamKey`), so a re-issue keeps its flag, and `registerChanges` never touches `flagged`
- Do not read a flight's SCHEDULED times on its date once it has an actual OUT — the date is the actual's, and a red-eye's schedule is the evening before; go through `lib/utils/flight-day.ts`. And do not write an OUT without its date following it: `updateFlight` does it (`dateForOut`), so a writer that bypasses it must too
- Do not print an airport's city or a source's name where the airport database has a name, or a registration and type as the logbook row spelled them where the aircraft database holds the aeroplane — one name each, everywhere
- Do not print a terminal on the Flight Deck, an "On blocks", a Block row or Est. OUT / Est. IN rows in the leg card — the gate number, the schedule, and the recorded time with "(+0:33)" are what the owner reads
- Do not read a briefing figure by column or line position — every one is labelled with `\s+` between its words; the spacing moves between prints
- Do not keep a briefing's printed METAR / TAF or show them — its airports' weather is asked live; and do not give the MCDU pages any order or format but the MCDU's (tonnes to one decimal, HHMM, HD/TL)
- Do not put the briefing back on one long page or in a list of sections, add a Next button at a page's foot (the owner: "unnecessary"), or put a way to it back in the flight form — it is five pages, reached from the flight card's right swipe
- Do not turn the brief's page by itself while it is open, or let the picture's scrub turn it (`data-no-swipe`)
- Do not tint anything the pilot did not write with `note-well`, or anything they did without it
- Do not build a `RegExp` out of a word of the OFP without splitting off what is not a letter or digit: "CAT1DME+VOR" broke TR698's whole brief
- Do not read the OFP's MAX FUEL AVAIL without adding its additional fuel
- Do not size a textarea by itself in a row: its own width is twenty letters (`NoteField`: absolute, over the words that size it)
- Do not show a NOTAM's or INTAM's text with the printer's line breaks — `reflowLines` / `notamBody` join them; and do not mark keywords by hand: `highlightSpans` is the one list (facilities bold, what closes them in the caution colour)
- Do not draw a computed MCDU field (INIT B's TRIP, TOW / LW, EXTRA) in the keyed cyan — it is green (`ref`); and keep an alternate's weather judged over ITS window and against ITS minima (`alternateConcerns`), never the destination's
- Do not put an import button back in a page header — imports (and exports) are the Import & Export page (`/import`, `useImportPicker`); a page that needs one links there
- Do not list the briefings on the Import & Export page or split its import into a row per kind — it is ONE drop zone that says what it reads, Export a card under it; a briefing is reached from its flight (the logbook card's right swipe, the Flight Deck's Briefing button and flights card)
- Do not write over, or take out of the Bin, anything a backup differs from; and do not restore with a bare `create` — without `restored` the server deletes it again
- Do not settle a contested note by the later edit alone — `mergeParts`; and do not widen it to a list where a row taken off must stay off
- Do not repeat in a dashboard card's body what its header (the tile's face) says — the flights card's body is the leg on show's OTHER facts. And do not fly a picture's labels stretched, append a morph copy before placing it, or measure a pair after another pair's copies went in (`runSharedMorph`: read pass, then write pass)
- Do not let a swiped-open row survive a press elsewhere, or let a press on another row both close it and open that row — `openRow` and its document listener in `swipeable-card.tsx`
- Do not close a dialog and navigate in the same step — the dialog's `useBackDismiss` marker release pops the new page. A briefing import skips the status dialog altogether
- Do not hand-roll a suggestion list under a field — `SuggestionList` (`components/ui/suggestion-list.tsx`) is the one (an inset well, 44px rows, inset dividers), and `AircraftTypeSuggestions` and the add-aircraft / add-airport candidate lists all render through it; the aircraft form, panel and page each carried a bordered `hover:bg-accent` web dropdown
- Do not ask an online lookup per keystroke or by itself on a form — a flight is looked up on the Lookup button (or Enter), a fleet on opening By fleet or on Find. And do not put Gates or Inbound back in the flight form: the form is for logging; they live on the dashboard's duty band and its panel (`useDutyLookups`, one cache). A lookup over an earlier one replaces what the EARLIER LOOKUP wrote (`lookupPatch`'s `previous`), never what the pilot entered — that is "Replace"
- Do not choose the leg a photo is for by which has BEGUN, or from flights with the tracked times laid in without leaving those out (`provisional`) — the outbound's photo went onto the return leg; `flightToComplete` takes the latest LANDED. And do not write a photo's times without `photoFlight`'s check: a photo of another flight is said and that flight offered, never written silently, nor may a day move unsaid
- Do not take a dialog's button that OPENS another record as its `onClick` — wrap it in `DialogClose` and open once the dialog has closed (`afterRef`, `photo-review.tsx`); the dialog's history entry popped the selection back
- Do not take the first result of an aircraft or airport search as THE answer — a partial registration ("9VB") is a question. Only a candidate marked `exact` fills a form, an import or a submission by itself; anything else is listed for the pilot to choose, or is no match
- Do not hand the year wheel a new options array per render — `yearOptions` keeps the SAME array while the range holds, and the range is anchored on TODAY (widened only when the viewed year falls outside). Anchored on the viewed year, every year spun rebuilt ~75 rows
- Do not put a segmented choice back as a pair of filled rectangles — it is `SegmentedTabs` (the action surface, a sliding indicator, `h-9` segments), as in the import dialogs, the Legality Check and the custom palette's vividness and depth (`components/ui/segmented-tabs.tsx`). And measure its segments from ONE ResizeObserver: reading `offsetLeft` in a ref callback that is rebuilt on every selection forced a layout per tap and attached a new observer to every segment each time, never disconnecting the old ones
- Do not animate a spacer's `height` to push content — it lays out and repaints everything after it every frame. Push with `useFlipPush` (one layout, a compositor transform)
- Do not tell the layers apart with shadows and rims — ground, card and control are generated tones (`--background` / `--card` / `--control`), each a visible step from the one under it; a rim and a shadow belong only to a surface that floats. Do not put `bg-card/70` or a `shadow-sm` on a card
- Do not let the page zoom again (the owner's call, Nov 2026: `userScalable: false` + `NativeFeel`'s `gesturestart`), and do not give a text field less than 16px on a phone (iOS zooms on focus regardless). Do not read `--destructive` as text — `text-destructive` is `--destructive-text`. Do not nest a focusable control inside a `role="button"` row; make the row a plain tap target and an inner element the keyboard target
- Do not put an action back on the card surface (`bg-secondary`, `bg-card`, `bg-muted`) or give it a rectangle's corners — a thing you press is a CAPSULE or circle on `.control-surface`, a thing you read is a rounded rectangle. On the card surface the context preview's action row read as more card. And do not use the REAL glass (`GlassContainer`) for an action that sits over a scrim, a row or a panel: the painted surface is the same look with no `backdrop-filter`, and these pop in on exactly the frames a readback would cost most
- Do not put a sync button or cloud back in the tab bar — it cost every phone a tab's width. Sync state is the bar's edge (`NavSyncRim`), the sidebar button's badge (`SyncBadge`) and the sidebar strip's words (`SyncStatus`)
- Do not fire a swipe action on the CLICK alone — the click straight after a swipe is lost on device (Delete took two taps). Actions fire on the lift (`fireOnPointerUp`, default on), and only for a press that started on the button
- Do not let a menu cross out of the panel its control belongs to — `regionFor` bounds `place` and `placeOver`; and do not drop `from.fill`, or a lit control turns into plain glass on its menu's first frame
- Do not leave the control visible under a morphing header menu — the control's surface is hidden while the menu is open (`from.hide`, from `controlBox`). Keep its `glyph`, start it from the SURFACE (`[data-hc]`) with its own four corners and fill, never the bare button
- Do not match a logbook search term exactly — go through `lib/utils/logbook-search.ts` (squashed fields, the route and date forms, the word fallback); and do not split a bare day number off a date in the word fallback
- Do not open a header menu by SCALING it from its button — a scaled radius is not the button's corner. It is a clip from the button's exact box and radius (`placeOver`'s `from.clip`), with the shadow on a sibling layer
- Do not shape or group header controls page by page, or put glass behind one — every action is a flat `HeaderControl` and the ROW decides its shape (`[data-header-actions]`: alone a circle, two joined, more with squircles between); a page lists them in order, VIEW (search, calendar, period) → TOOLS (import, Legality Check, alerts, read-from-photo) → CREATE (+, last) (`header-controls.tsx`). And do not add a Refresh button: every list follows every write and every sync, so it re-reads the same rows, and it reads as "sync" — which is the sidebar strip's job
- Do not bring glass back in any form — no `backdrop-filter` surface, no translucent face, no specular rim, no press bloom or spotlight (the owner, Dec 2026: "total removal of glass component"). A raised surface is `Surface` (`--on-surface`, `--surface-shadow`); what is painted on it is `--on-surface-*`, solid
- Do not blur or veil the header — it is the solid `ChromeBand` (`--chrome`, a palette token) and the page a rounded sheet under it: `SheetCorners` in every panel at `--chrome-top`, and a large-title page's scroller `.chrome-ground` with its content in a `.page-sheet`. A new panel or overlay with the header over it gets its own `SheetCorners` (its box `relative`), and a new large-title container takes `.chrome-ground` and `.page-sheet` the same way. `--chrome` is the status bar's colour too (`groundHex`, the boot script's `theme-color`)
- Do not animate the header search's WIDTH — it grows and shrinks by a CLIP (`header-search.tsx`: the real field clipped from the old box on a grow, a ghost of the old field clipped onto the new box on a shrink), its contents carried by a transform with the travelling edge, idle measured as the search BUTTON's own box (`readBox`) so it opens out of its button on both sides and closes back into it, the other actions fading (`fadeBesideOut` from boxes read on the tap — the open hides them in the same commit — and `fadeBesideIn`), on `HEADER_MOTION_MS`, with no reflow per frame. Do not give the search a pressed state (`[data-search]`). Do not set `applied` false in `close()` (a page whose toggle lands a render later read applied → editing for a commit), and do not let `close` run twice for one opening (`closingRef`: its blur's `finishEditing` toggled the page again and re-opened the search). And do not hide the flying title while the search is open — the field covers it, and it must be there to rise under the field
- Do not put a header button on `--control` — buttons on the band are `--chrome-control`, a step LIGHTER than the band (white in the light), where `--control` is the grey of a button on a card
- Do not store a box read with `getBoundingClientRect` for something placed `fixed` while a page transition may be running — read it with `layoutRectOf`, or a resize mid-slide leaves it a tenth of the screen out (the Flight Deck's open card); and do not let a re-measure that finds nothing set the card's region to null (it becomes a floating dialog)
- Do not fade the Flight Deck's open card in place while its page moves — the card is portalled (fixed) and the page under it slides back in from a tenth of the screen on a Back (`.page-pop-in`), across on a tab, out from under a flight (`.behind-pop`); faded on its own over 90ms (`.deck-card-back`, gone) it stood still while the timeline slid, and the tiles under it showed through it for a moment — the owner's "expanded card still flashes when navigating back" (23 Dec 2026). It RIDES the page (`WidgetSheet`'s ride): each frame of the move it is put where the grid is DRAWN and at the page's own opacity (every ancestor's, multiplied — rising only on the way in, falling only on the way out, and left at nothing when it has gone, as the page's classes come off when it hides), the part of the grid UNDER the card clipped away for the ride (`clip-path` with a hole in the grid's own coordinates — on a phone the whole veil, on a wide grid only the capped card's box, so the tiles beside it still show veiled). It rides OUT too as a flight slides in over it on a phone (`under`), and is shown again under the flight when that ride ends, so a flight that never arrives cannot leave it unseen. Only a card set aside under a flight, or one mounted away from its page, is simply `invisible`
- Do not let the Flight Deck card take an Escape that is not its own — one already handled (`defaultPrevented`), or pressed inside another layer (the sidebar's `nav`, a dialog, menu or listbox) or a field outside the card (a flight's form beside it on an iPad): the window listeners each closed their layer AND the card under it. The card marks the Escape it takes
- Do not turn the Flight Deck timeline with a mouse wheel on React's `onWheel` — it is passive and cannot stop the page, so one turn moved the strip AND the tiles under the sticky timeline. The native wheel listener turns the strip and stops the page (a sideways trackpad swipe is the scroller's own)
- Do not tick the page clock (`usePageTick`, `useTick`) on a 60-second interval — it drifts, and a firing a hair early reads the old minute and leaves it a whole minute more. Each tick is a timeout aimed at the next minute's boundary
- Do not act on the CLICK for a control that acts on a field being typed in (the search's ← and ×) — `pressAction` acts on the press and swallows that press's click (released by the next press, never past it); on the click a focused search took two taps to close
- Do not move the flying title along an arc, or settle it at half the SCROLL — it rises with the scroll and goes across on an ease-out cubic (`pathAt`, as the reference does), and settles by where it IS: into the bar with more than half of it in the header area (`overHalfIn`). And do not scroll a panel for the header with the browser's smooth scroll — `animateScrollTop`, on the header's one clock
- Do not give a menu that grows out of its control a box-shadow beside its clipped face — its lift is a drop shadow on the wrapper (`--menu-drop`, none in the dark), its hairline an inset ring inside the clip; a full-shape shadow round a face still opening showed as dark corners
- Do not animate the context preview by SCALE again (a `layout`/`layoutId` FLIP, or a `scale` on the card) — it is laid out once at its resting size and moved (`x`/`y`) and revealed (a `clip-path` inset from the row's own box, `round 12px`). A FLIP squashed an empty box on the close and stretched the corners on the open, and put the virtualised rows into framer's measurement pass if a `layoutId` was used. Keep the card at the ROW's width, keep the detail under the closing clip rather than fading it first, unmount on the card's `onAnimationComplete` (never a timer of the close's own length), and anchor on `[data-slot="card"]`, not the row wrapper
- Do not give the context preview's backdrop a blur — it is a plain darken (`SCRIM`). Full-viewport `backdrop-filter` layers each sample the one below, so the whole stack recomputes every frame their opacity changes, and that landed on exactly the frames the card is travelling. Giving it its own short clock helped and was not enough; the reference implementation this morph was measured against has no blur either. A DIALOG's backdrop keeps its blur — nothing is animating a card behind it
- **Blur animation rules, app-wide.** Never ANIMATE `backdrop-filter`, `filter`, `mask-image`, `height` or `top` — they are layout- or paint-bound and re-rasterise every frame. Animate `opacity` and `transform` only. Where a progressive blur has to appear or disappear, fade the layers' OPACITY on a SHORT clock of their own (~160ms) rather than the surrounding motion's, so the blur settles before the thing it sits behind has finished moving and the rest of the animation composites a texture that no longer changes. And keep the stack to THREE layers on a full-viewport effect: each layer samples the output of the one below, so it is a chain rather than a sum, and the fourth link is the one a weak mobile GPU shows. `RadialBlurBackdrop` and `SIDEBAR_BACKDROP_BLUR` both follow this; `ChromeFade` is static and does not animate at all
- Do not fade a `backdrop-filter` layer by fading an ANCESTOR — an element with `opacity` below 1 (or `will-change: opacity`, a mask, or a filter) is a **backdrop root**, so its descendants' `backdrop-filter` can only sample inside it. The context preview's `RadialBlurBackdrop` used to sit inside the scrim that fades: for the whole morph the layers blurred nothing, then the full stack snapped on the instant the scrim hit exactly 1 — a hitch at the end of the animation, and the part of that overlay most likely to be felt on a phone. Fade each LAYER's own opacity instead (an element's own opacity is fine — the root is an ancestor boundary), which is how `SIDEBAR_BACKDROP_BLUR` has always done it. A CSS transition there also needs the layers to MOUNT at 0, or there is no previous value to run from
- Do not use `transition-all` (or `transition: all`) anywhere — name the properties (`transition-colors`, `transition-[background-color,color,scale]`). It includes `visibility`, which is how the kept-alive stack hides pages, so every element carrying it there started a visibility transition — and was restyled every frame — on each tab switch, and it makes each style change compare every animatable property, Tailwind's ~87 registered custom properties included. Tailwind's plain `transition` does not include `visibility` and is fine
- Do not write a custom property on a CONTAINER per frame or per tap — it inherits, so the write restyles the container's whole subtree. The glass's spotlight properties go on its own empty element (`.GlassSpotlight`, reached from outside with `glassSpotlight(root)`); written on the glass root they restyled the entire nav (~170 elements, 45–60ms at 4×) on every tap and every frame a finger moved over it
- Do not drop `content-visibility: hidden` from a hidden kept-alive page. `visibility` alone is inherited, so the tab switch restyled BOTH pages' whole subtrees (~1,400 elements, 155–171ms at 4×); `content-visibility` skips the hidden one entirely and keeps its scroll offsets. `visibility` stays beside it for an engine without `content-visibility` — the result on screen is the same either way
- Do not arm a `SwipeableCard` row on pointerdown or on an ordinary focus, and do not leave it armed — it arms on a sideways move past `ARM_SLOP` (the move starts the drag), on focus of its keyboard stand-in only, and disarms once it has settled shut. An armed row carries framer's drag feature AND the layout-projection node drag brings; every render of it then reads the document's scroll, a forced layout of the app — ~210ms of the tap that opened a flight, and once per keystroke in a flight-form row that had been tapped
- Do not let a `useVirtualizer` measure its scroller with TanStack's default `observeElementRect` — pass `observeElementRect: observeRectAfterLayout` and `initialRect: viewportRect()` (`lib/utils/virtual-scroll.ts`). The default reads `offsetWidth`/`offsetHeight` in the layout phase of the commit that mounts the list, a forced layout of the arriving page (~240ms of the first Crew visit at 4×). And keep `data-index` on every row even where nothing measures: `scrollToIndexSettled` finds the row by it, and without it the A–Z rail's correction never lands (the row stops under the header)
- Do not refresh a kept-alive page's data synchronously in its `usePageActive` callback — wrap the re-read in `whenIdle`. Every write path already updates the shared cache, so the re-read is a safety net, and inside the callback it ran in the tab switch itself. Detail-panel re-syncs and clock updates (`setNow`) stay immediate; only the data re-read waits
- Do not hide a nav layer (the pill's tab row in sidebar shape, the sidebar list in pill shape) with inline `visibility`/`pointer-events` — both INHERIT, so each flip restyled the layer's whole subtree (~170 elements, 53–93ms at 4× on every sidebar open AND close). It takes `.nav-stowed` (`content-visibility: hidden`, with a `visibility` fallback under `@supports not`), which is skipped: not restyled, painted, hit-tested or focusable. Opening still styles the list it reveals; closing costs nothing
- Do not read `window.innerWidth`/`innerHeight` in a render or a mount effect — it forces a layout of a dirty page. `viewportRect()` is CACHED (refreshed on resize) for that reason: as a `useVirtualizer` argument it was evaluated on every render of every list, 111ms at 4× on the tap that opened FDP. And let TanStack's attach-time `scrollTo(0)` go (`scrollToFn: scrollAfterAttach`) on a list that owns its scroller: a new scroller is already at 0, and the call was a 98ms forced layout on the first Airports visit. Not on the roster agenda — its scroller is the page's and may already be scrolled. Likewise a scroll-margin measurement takes its first reading from its ResizeObserver, never a synchronous call in the mount effect
- Do not let the nav re-render with the shell — `NavPill`, `SidebarNav`, `SidebarNavItem` and `PillBarContent` are `memo`ized, and the props handed to them must stay stable (the mobile morph's open-sidebar callback is a `useCallback`). The shell re-renders on every selection change and the morph on every phase; unmemoised, opening the sidebar re-rendered all eleven sidebar links per phase (measured: 48 fibers for the whole open, from several hundred)
- Do not feed the flight form's auto-save from a debounced copy of the form held in STATE (`useDebounce`) — that state change re-rendered the whole form (~300 fibers) half a second after every open and after every pause in typing, to hand the effect a value its own closure already had. It is a timer in an effect keyed on the form, reset by every change, so the closure is the latest form when it fires. And keep `FlightForm` `memo`ized on `flightId`/`isDesktop`/`editingFlight`: every caller passes inline `onFlightAdded`/`onClose` arrows the form never calls, which re-rendered it twice more on each open
- Do not bind a flight-form text input straight to `updateField` — use `DraftInput` / `RemarksField` (`useDraftText`): the field shows its own draft and commits to the form in a transition, so a key does not wait for ~50 rows to re-render. And do not size a growing textarea by `height = auto; height = scrollHeight` — that is a forced layout per key; `RemarksField` grows by a CSS mirror in the same grid cell
- Do not put `transition-all` on a flight card — its visibility is toggled by the context preview, and `transition-all` animates `visibility`. Measured: hidden→visible still computes `hidden` for the FIRST FRAME, so the overlay unmounts and the row is blank for a frame (the flash on collapse); visible→hidden holds `visible` for the whole 150ms, so the source row shows through the opening morph as a second copy of the same flight. `transition-colors` is what the hover/selected states actually wanted
- Do not let the flight card's press-and-hold fire on a row whose SWIPE PANEL is open — the actions are showing and the card has been pushed aside to reveal them, so a press there is aimed at a button, not at holding the card. `SwipeableCard` publishes `data-swipe-open` for exactly this (unconditional, unlike `data-swipe-active`, which is scoped to `separated` rows because it drives their divider morph)
- Do not tear the context preview down on the dismissing tap — the morph runs BOTH ways, so closing collapses it back onto the row first. And keep the source row `invisible` while it is up, or the copy opening on top of it shows the same flight twice through the scrim
- Do not switch a `motion` component's `style` between two differently-shaped objects — a motion component does NOT clear a style property that merely disappears from the object. Measured on the context preview: the collapsed branch set `position`/`top`/`left`/`height` and the expanded branch omitted them, so they stayed on the element for the whole morph, the card never left the row, and there was no layout change for `layout` to animate. Supply every key in BOTH states
- Do not release a `useBackDismiss` marker synchronously in the effect cleanup — `history.back()` lands in a later task, so a teardown immediately followed by a re-run (React StrictMode double-invokes every effect in development, and any fast `active` toggle does the same) issued the `back()` after the new effect had already pushed a fresh marker and attached its listener, and the overlay dismissed ITSELF a few hundred ms after opening. The release is deferred by a task and cancelled if the effect comes straight back, which also stops the stack growing an entry per remount
- Do not let the flight card's hold arm from a press on the row's own CONTROLS — the pointer hooks sit on `SwipeableCard`'s outer container, so the swipe buttons are inside them, and a thumb tap on Delete or Briefing outlasts `HOLD_MS` on a phone. Bail when the press starts on a `button`/`a`/`input`/`textarea` or inside `[data-swipe-actions]`
- Do not put the flight card's ACTIONS back behind a press-and-hold — they live in the swipe panel behind `…`. A hold is an invisible gesture that nothing advertises, and as the actions menu it competed with the swipe and the scroll for the same pointer. The hold now drives the CONTEXT PREVIEW instead, which is a different job (a look, not a menu) and the one thing a hold has always meant; it still needs the movement cancel and the synthetic `pointercancel`
- Do not scroll a row to `--chrome-top` — the quick-scroll rail parks it at `--chrome-clear`, where a list's first card sits, not against the bar's edge
- Do not let the bottom nav hide on scroll — it is the app's primary navigation on a phone, and it disappeared exactly when a long read made you want it, with a scroll UP as the only way back. The machinery for it is GONE, not merely switched off, and that is the point: `ScrollNavbarProvider` sat at the very top of the app tree and flipped a `hideNavbar` state on every scroll direction change past a 10px threshold, so a single flick re-rendered the whole tree — six mounted keep-alive pages, the shell, the virtualised logbook — to compute a value the nav had already stopped reading. Do not reintroduce a scroll handler that writes state anywhere above a page
- Do not revalidate the whole flight list after the flight form saves ONE flight — auto-save runs every half-second of typing, and `mutate(CACHE_KEYS.flights)` read every flight back out of IndexedDB, re-sorted them and had SWR deep-compare the result for each save (~150ms at 4× on 1,200 flights, while typing). `refreshSavedFlight` writes the stored row into the cache with `insertFlightSorted` (`revalidate: false`), which keeps every other row's reference — so SWR's compare short-circuits on them — and still moves a flight whose date or time changed. It falls back to a full revalidation only when it has no stored row to hand
- Do not `refresh` a data hook with `mutate(undefined, { revalidate: true })` — clearing the cache first flips `isLoading` true and flashes the list's skeleton on every background refresh, and it hands out a NEW array even when nothing changed, which defeats SWR's default deep `compare` (`dequal`) and makes every downstream memo recompute (the FDP pipeline, the dashboard aggregates, the calendar's flight-date map). Bare `mutate()` revalidates in place. For the same reason `isLoading` must NOT be `isLoading || isValidating`: SWR's `isLoading` already means "no data yet", and folding in `isValidating` turns every revalidation into a skeleton
- Do not construct an `Intl.DateTimeFormat` per call — go through `lib/utils/tz-format.ts` (`tzFormatter` / `tzOffsetName`). — resolving locale and timezone data is by far the most expensive part of formatting, and `getAirportTimeInfo` built TWO per call while the logbook parser and the roster executor each resolve a departure and an arrival offset PER SECTOR, and the schedule parser's `normalizeTimeToUTC` resolves one per TIME TOKEN (~six a row). Cache the FORMATTER (stateless, and every caller still hands it the current instant), never the resolved offset — a cached offset pins whatever DST was in force the first time that airport was seen. Measured on 800 lookups across 8 zones: 143ms → 8ms
- Do not look a reference record up with `array.find(a => a.code.toUpperCase() === …)` — the airport table is ~10k rows and that allocates an uppercased string for every one of them, per lookup. `getAirportByICAO`/`getAirportByIATA` are backed by a `WeakMap` index keyed on the array itself (no invalidation to get wrong: a new array is a new key), and they must keep `find`'s FIRST-match rule, which `airport-code-index.test.ts` pins. The same shape appears wherever recents are resolved — build the Map once, then look up
- Do not seed a reference table in ONE transaction — Chromium serves every IndexedDB database on an origin from one backing store, so writing the ~29k bundled airports in a single transaction held every request on the origin (the user DB and the sync engine included) for ~26 seconds on a fresh profile. `seedAirportsTable` writes in chunks with a gap between, overwrites in place (no empty-table window), and stamps the version LAST — and do not pace the chunks with a bare `setTimeout(0)` either. Nothing in the app is ONE transaction: adding a flight is a chain of about eight, each started when the last finishes, and with no real gap the next chunk was always queued first, so the chain waited a whole chunk at EVERY step. At 1000-row chunks that made adding a flight take 2–6s for the ~15s after the first flight form opened on a new install (measured; it had been misread as "slow while sync is failing", because offline the seed's fetch fails and it never runs). `SEED_CHUNK` 250 with a `SEED_GAP_MS` 48 gap: adds 0.3–0.7s during the seed, and the seed itself finishes sooner
- Do not seed a `useState` from `syncService.getStatus()` (or any browser-only value) in a server-rendered component — the server renders "offline", the browser knows it is online, and the first render disagrees with the HTML. Read it with `useSyncExternalStore` and an "offline" server snapshot
- Do not push a whole record for an edit — `updateEntity` sends `changedFields` + `baseSeq`, and the server applies only those fields. A whole-record push from a device that hadn't caught up is what reverted other devices' edits
- Do not save an edit form's whole copy of a record — diff it against the form's BASELINE (`formPatch`) and follow the live row with `rebaseForm`. A form open across a pull otherwise sends the stale copy back as an edit and reverts the other device's work with nobody touching the form
- Do not clear a fetch timeout before the body is read — a stalled body wedged the sync lock forever. Read inside the timeout (`fetchWithTimeout(input, init, read)`, `authFetch`)
- Do not delete a queue row the server has not confirmed, whatever it answered and however often; and do not wipe unsynced rows in a full resync
- Do not exclude `.pnpm/**/*@gutenye*` (or any pattern that catches `@gutenye/ocr-models`, `onnxruntime-node` or `sharp`) from file tracing — that is what made the deployed `/api/ocr` fail with "Cannot find package '@gutenye/ocr-node'" for months, so every photo paid an upload and a refusal before being read slowly in the browser. Trim onnxruntime-node's OTHER platforms' binaries instead (`next.config.mjs`), and check `GET /api/ocr` reports `available: true` after a deploy
- Do not hand the OCR engine an image larger than `OCR_MAX_SIDE` — detection runs at whatever size it gets, and a 12MP photo took 19s where 1024px took 1s with identical results. Cap it on the client AND in the route, and decide on pixels, never file size
- Do not let the browser OCR engine load its runtime from webpack's hashed URL, or import bare `onnxruntime-web` without the WASM-only alias — the hashed copy cannot be precached (the first offline OCR failed) and the default entry is 24MB of WebGPU build the engine never uses. And keep the alias on the NON-bundled `ort.wasm.min.mjs`: the bundle starts its threads from its own hashed URL, so a threaded engine could not start offline; the plain build takes the glue (and the thread script) from `wasmPaths.mjs` at `/models/`
- Do not send a photo to the server first when the device can read it — the server path (re-encode, upload, a function in `iad1` that may be cold, a session lookup) was ~10s on a phone in Singapore, where the device engine reads it in ~1.5–3.5s. The device goes first, the server is the backstop (`HEDGE_MS`, or a device failure); `ocr-routing.test.ts` pins it
- Do not run the device OCR engine on the page's main thread — it runs in `engine/ocr.worker.ts`, so the UI is not one of its compute threads; and do not give it every core (`ocrThreadCount` leaves one for the UI)
- Do not animate a CSS custom property on a container — not a registered `@property`, not a keyframed `--var`. An inherited custom property changing every frame restyles the container's WHOLE subtree every frame: the glass's specular drift did that on every glass surface, which in the nav and the header is most of the app — ~1.8s of every 2s idle at a 4× CPU throttle, 29 frames in 3s on an idle logbook. And it did not even move the glint: `--glass-rim` is declared on `:root`, where its `var()` resolves, so the animated value never reached the paint. If something must move, animate a transform or opacity on the element that draws it. A spinner left running behind the OCR processing dialog is the same mistake in miniature
- Do not compute something per DAY by filtering every duty period — the day-by-day timeline this was learnt on (removed with the old Quick Check) took ~40s at a 4× throttle on a long logbook. The same goes for `deriveDutyStatus` (`indexWindows`) and `applyAcclimatisation` (`acclimatisedOffsetsAtEachDuty`): a whole-timeline pass must be one pass, and each keeps the per-item definition as its test oracle
- Do not compute the FDP timeline's rolling line per DAY, or for the whole career — `rollingSeries` evaluates `rollingAt` only at the breakpoints inside what is drawn (a view either side of the screen), off a prefix-summed index (`createRollingIndex`). And do not split it into a second chart with its own zoom again: the owner asked for the limits and the duties in sync, and one scroller is what guarantees it
- Do not leave an unarmed `SwipeableCard` row without its keyboard stand-in. The action panel only mounts once the row is armed, and most rows' content is not focusable, so without the `sr-only` "Show actions" button Tab could never reach Delete or `…`. Focusing it arms the row and hands focus to the first real button a TASK later — the arming render commits inside Tab's own focus change, so a synchronous `focus()` there is overridden and focus lands on `<body>`. The flag is set in the ROOT's `onFocusCapture`, because the stand-in is removed before its own `onFocus` can run
- Do not pass `dragControls` (or `drag`) to an unarmed `SwipeableCard` row — framer mounts its whole drag feature for EITHER prop, and fifty rows of it plus their action panels was ~800ms of the tap that opens a flight. The row arms on first pointerdown/focus and hands that pointerdown to the drag controls, so the first swipe still swipes
- Do not write `?selected=` to history INSIDE the tap — Next applies the write as a router transition, but one made inside a click renders synchronously, in the click, and takes the selection's own transition with it (the whole flight form rendered before the tap could paint: INP 656ms at 4×, 96ms deferred). `writeUrlAfterTap` defers it one task, `pendingUrlWriteRef` covers the gap, and the selection itself commits as a transition. Keep `pushedBaseRef` in the "is it already open" test, or a second tap inside that task pushes a second entry The deferred write is ONE at a time (a second inside the task supersedes the first but keeps its push), is dropped if the pathname changed before it fires (it would put the old page's URL on top of the new route), and a close inside that task cancels the pending push instead of calling `router.back()` — there is no entry to go back over yet, and the back would pop the page before it
- Do not let a navigation link scroll — every nav navigation passes `scroll: false`. Next's scroll-into-view after a route change is a forced layout of all six kept-alive pages to scroll a document that cannot scroll
- Do not read layout (`getBoundingClientRect`, `scrollHeight`, `offsetHeight`) in a ref callback, a layout effect or a mount effect — that is the middle of React's commit, so it forces a synchronous layout of the whole app which the rest of the commit then dirties again. Take the first measurement from a ResizeObserver callback (it fires after the browser's own layout, before paint): the keep-alive stack, the scroll indicator and the remarks textarea all did this, at 90–290ms each per open at a 4× throttle, and the logbook list's one-shot row calibration did it on every cold start (~230ms at 4×, the biggest native cost before the first card painted). During a gesture, reuse the rect the last frame already read (`GlassContainer`'s release ripple)
- Do not let a `<Link>` that only becomes visible during an animation prefetch on visibility — Next's viewport prefetch downloads AND evaluates the route's chunks, and the sidebar's links all came into view on the morph's first frame (~40 requests, ~650ms of long tasks at 4×, on the first open of every session). Sidebar links pass `prefetch={false}` and `prefetchNavRoutesWhenIdle` warms the same routes when nothing is moving. A new nav item goes in `nav-sections.tsx` and is warmed with the rest
- Do not load the whole airport table to find one or two airports — `useAirportByIcao` is a primary-key `get` (answered from the in-memory list when something already loaded it at the current revision). `useAirportDatabase` is for screens that LIST or SEARCH airports; the flight form read all ~29k rows on its first open of every cold start to answer two lookups
- Do not let `useAirportByIcao` report a gap as "no airport". Three rules keep it honest, and the flight form depends on all of them because it computes night time and day/night takeoffs and landings from the two airports and SAVES the result: the effect is keyed on the airports REVISION as well as the code (keyed on the code alone, any write — a custom airport, a favourite, a seed — emptied the peek and nothing ever looked again, so an open form saved zeros); between a write and the re-read it answers with the LAST KNOWN airport, not `undefined`; and a miss before the seed has finished (`isAirportTableSeeded`) is `undefined`, not `null` — a new install writes ~29k rows over ~15s, and a flight opened in that window found VHHH "missing" and saved its landings as 0. The form in turn treats `undefined` as PENDING (`airportsPending`) and holds the stored night and takeoff/landing figures until both airports are known
- Do not parse or write the airport dataset on the main thread when a worker can — `seedFromSource` runs `airport-seed.worker.ts` (the 5.7MB `response.json()` alone was a ~500ms task on a new install's first flight open) and falls back to the page only when no worker starts. Keep `writeAirportRows` the ONE implementation both call, keep its chunking and its version-stamped-LAST rule, and keep the revision bump on the PAGE side when the worker reports done — the worker's module copy of the counter is not the one anything reads
- Do not mount a Radix Accordion/Collapsible OPEN in a screen that opens on a tap — its content measures itself with `getBoundingClientRect` in a layout effect, which is a forced layout of the whole app in the middle of that commit (~100ms at 4× on every signed flight). A disclosure that opens with a `grid-template-rows` 0fr→1fr transition needs no measurement
- Do not slow down `hhmmToMinutes` — it is called inside every flight sort comparator and every duty-period loop. The `H:MM`/`HH:MM` fast path reads character codes; anything else falls through to the general parse, and `hhmm-to-minutes.test.ts` pins the two to each other
- Do not call `toLocaleDateString`/`toLocaleTimeString` per cell or per row — each call builds a new `Intl.DateTimeFormat`. Hoist a formatter to module scope (`CELL_DATE` in the roster month, `DAY_HEADING` in the agenda) or go through `tz-format.ts`. And for UTC or home base the arithmetic IS the answer (`wall`, `ymdOn`) — `dayKeyAt` only reaches for a formatter for another NAMED zone
- Do not let a digit read from a blank (`----`) slot reach the extractors — `dropDashReads` drops a digit-bearing read below 0.75 confidence or 0.55 of the median line height. On the device engine photo 3's empty IN read as "1000"; the `device` fixtures pin it
- Do not swap the OCR models for dynamically quantized int8 ones — measured in onnxruntime-web, recognition got slower and read none of the seven photos correctly
- Do not recognise every detected box — the OCR pipeline reads top to bottom and STOPS at the MCDU screen's last line (`MCDU_STOP`), so the keypad (half the boxes) never reaches the recognition model. A change that sorts, filters or batches the boxes must keep that order and the drop of anything read past the stop
- Do not go back to `@gutenye/ocr-node` / `ocr-browser` — their plumbing recognised the keypad, pulled in 10MB of opencv.js for the browser, and had no way to stop early. The models are the same; `lib/ocr/engine/core.ts` is the plumbing, once for both runtimes
- Do not load a cross-origin resource without CORS (`crossOrigin="anonymous"`, or a CORP header from its server) — every response carries `Cross-Origin-Embedder-Policy: require-corp` so the OCR engine can run multi-threaded, and a no-cors cross-origin image, script or iframe is now BLOCKED, not merely opaque. Do not drop the COOP/COEP headers to get one working, and do not switch to `credentialless` (Safari lacks it, so the platforms would diverge)
- Do not call `skipWaiting()` on install or reload on every `controllerchange` — a new worker waits for the user's "Update"; and do not put `/_next/static` back in the trimmed dynamic cache
- Do not serve a cached page whose files the worker does not hold, or store a page before its files — `missingAssets` / `storePage` in `sw.js`; after two deploys such a page opened blank. And do not serve a page payload (RSC) cache-first: one from another build makes the router reload the whole app
- Do not lower `experimental.staleTimes` or let the client router refetch a page it already holds — the first tab switch after five minutes away waited on a server round trip
- Do not close `setSelectedId` / `backFromDetail` over the route — read it through `routeRef`; a new identity per navigation re-rendered every kept-alive list's rows
- Do not read `usePathname()`, `useSearchParams()` or the current route's selection inside a kept-alive page — `useRouteShown`, `usePageSearchParams` and the scoped `useDetailPanel` (`KeepAliveDetailPanel`) answer for that page alone, or every navigation re-renders every hidden page
- Do not give a lookup a null key while its page is hidden — pause it (`useHiddenPause`, spread into the SWR options) and ask again on return only when stale (`useRevalidateOnReturn`); and do not put a page's visibility, or a `now` finer than the minute, into a model every tile reads
- Do not put whole airport rows back in the airports list, or answer a lookup that needs a position or a zone from it — the list is `AirportListRow` (codes, name, city, country, favourite) and everything else asks the table by key. And do not build a code index over the whole list to find a handful of airports
- Do not read a kept-alive page's visibility with a rendering hook (`usePageActive`, `useRouteShown`, `useSyncExternalStore` on the store) where all it does is start, stop or pause something — `usePageHiddenRef`, `usePageTick`, `useHiddenPause`; render on visibility only what is DRAWN differently off the page
- Do not let SWR keys made from what is on screen grow without a bound — a new family of them takes one of `swr-trim.ts`'s prefixes; and never drop a key a mounted hook reads
- Do not trim the worker's asset cache by age alone — `trimAssetCache` keeps every file a cached page names
- Do not hand a list hook freshly read rows without `keepUnchangedRows` — every memoised row then redraws on every refresh; and do not re-read a whole table after a sync that named the rows it wrote (`refreshChangedData`, `patchFlightList`)
- Do not set a context value (the preferences above all) to a new object when nothing in it changed — everything reading it redraws, hidden pages included
- Do not leave a `setInterval` running while the app is hidden — `everyWhileVisible`; and stop a page clock with the document's visibility as well as the page's
- Do not re-fetch every offline page on launch, or an OCR model the cache holds unchanged — `HEAL_CACHES` puts back only what is missing or of another build, `refreshModel` asks with the ETag
- Do not change the default dark palette's band or sheet without regenerating the iOS launch images (`scripts/generate-startup-images.mjs`)
- Do not scroll the deck to open a card, or let the page scroll under an open one (the scroller is held while a card is up)
- Do not compare `getBoundingClientRect().top` with a `top` or `--chrome-top` without taking the scroller's own top off: a banner over the app moves the scroller
- Do not reload the app on a tap without asking `unsavedNow()`; and a form with a Save of its own outside `DetailFormPanel` holds itself (`holdUnsaved`)
- Do not give the manifest a `theme_color` while the theme follows the phone — Chrome takes it only at its daily update check, and a phone switched dark kept a light bar under a dark app until then; without one the phone colours the bar at once. And do not put a static manifest back in `public/`, give it a fixed `theme_color`, change its URL, or drop `crossOrigin="use-credentials"` from its link — `/api/manifest` answers each device's sheet colour from the boot script's `oooi-bar` cookie, which is what colours Android's navigation bar; and keep the worker's manifest network-first
- Do not read `usePathname()` in a component every kept-alive page renders (`PageContainer`) — inside a kept-alive page the route is `useKeepAlivePageKey()`; and do not register a kept-alive page's header Back or actions on `usePageActive()`'s boolean — `useRegisterHeaderBackWhileShown` / `useRegisterMainActionsWhileShown`
- Do not record which route a detail content belongs to in a LAYOUT effect of the provider — a page sets its panel from the route store's callback, a child layout effect that runs first; `baseRef` is an insertion effect
- Do not count days between two local midnights with `Math.ceil(ms / day)` — a summer-time change makes one of them 25 hours; round
- Do not render a `<meta name="color-scheme">` (Next's `viewport.colorScheme`) — Next re-inserts metadata on client navigations and Chrome restyles the whole document for it; `color-scheme` is set on <html> by next-themes and by globals.css
- Do not parse a "YYYY-MM-DD" with `new Date(s + "T00:00:00Z")` / `Date.parse` inside a loop over duties or days — `utcMidnightMs`
- Do not build a date string to compare with a stored "YYYY-MM-DD" without zero-padding it, and do not hand `useDayKey()`'s whole "local|utc" key to something that wants a date — take `utcDayOfKey(key)`. Unpadded, "2026-12-3" sorts after "2026-12-22"
- Do not read "today" in a memo keyed only on data — a dashboard left open overnight froze its recency and its period. Depend on `useDayKey()`
- Do not let recency read as met on or after its lapse date, whatever the counts say, and do not count a flight exactly 90 days back — `lapseIso` is the first day NOT current
- Do not parse a date-only string with `new Date("YYYY-MM-DD")` for a LOCAL comparison — it is UTC midnight, the previous day west of UTC. Build it from its parts
- Do not compute night time against an airport without `hasCoordinates` — a blank custom airport is 0°N 0°E — and do not write 00:00 over a stored night when the position is missing
- Do not write a setting's DEFAULT into the synced `settings` record, and do not write a group as one field — a device states only what the user changed (`settingsPatch`), one field per preference, or a new device's untouched defaults overwrite the account and two devices' changes to one group revert each other. Theme, palette and custom palette are the only device settings; everything else goes through `saveUserPreferences`
- Do not hardcode PICUS for a first officer's flown leg — it is the pilot's own setting (Settings › Logging), dated by the check-out, with SIC when unset. Read the role convention through `getLoggingProfile()` / `withLoggingPreferences`, never the bare crew card
- Do not ask the sun at a gate time — `wheelsTimes`; and do not show or store what it estimates
- Do not take a report's warning no further than the plan — the finished import says it (`notes`)
- Do not call an unnumbered flight back to its own airport a return to ramp unless it came off the crew logbook report and is 30 minutes or less
- Do not leave a flight with no OFF/ON at a flight time of 00:00 or without takeoffs and landings — `airborneTimes` falls back to OUT/IN for both (the owner's rule: OUT/IN are the next best evidence of when it flew), in `recalculateFlightFields` and the form alike
- Do not recompute any role time once one of the five (PIC, SIC, PICUS, Dual, Instructor) is pinned
- Do not treat an hour category set with USE as a pin — an override whose figure equals the block FOLLOWS the block (`categoryState` "block"); only a different figure is the pilot's. And do not write a new block time except through `updateFlight`, or the categories following it are left behind and read as pins
- Do not mark a session expired on a 401 alone, and do not start a passkey ceremony from a background trigger — probe first, and require user activation
- Do not send a sync without whose logbook it is (`userId`), or call a session valid without comparing whose it is with this device's (`owner`) — a cookie left by another pilot's cancelled sign-in put one pilot's flights in the other's logbook
- Do not issue a session without the device's id where it is known (`issueSession`'s `deviceId`) — registering made a second row that signing out left alive
- Do not let a removal that did not reach the server (a session, a passkey) go unsaid
- Do not let a sign-in as a different account inherit this device's data — `dataOwner` decides, and the switch clears it
- Do not compare a pulled record against the local one by clock — rebase it (`planLocalApply`): the server's copy plus whatever this device has pending. Only a pending create or a dead-lettered row falls back to last-write-wins
- Do not revoke a session before pushing — every sign-out path runs `confirmUnsyncedLoss` FIRST, while the session still works
- Do not reload a whole reference table on mount to notice a write — `useAirportDatabase` re-read all ~10k airports from IndexedDB every time it mounted, and the flight form mounts on every flight tap. Writers bump `getAirportsRevision()` and the hook reloads only on a mismatch. Every write to `referenceDb.airports` starts in `airports.store.ts` (the seed — which may run in `airport-seed.worker.ts` and bumps the revision when it reports done — addCustom and markAirportFavorites) — a NEW writer must bump it too, or a cached copy goes stale. Capture the revision BEFORE the read, so a write landing mid-load leaves the cache looking stale rather than falsely current
- Do not compute a list twice in JSX — `xs.some(p)` for the section guard and `xs.filter(p)` for the rows is two full passes per render, and on the airports page that was two scans of the whole reference table for a handful of pinned entries. Derive it once in a `useMemo` and test `.length`
- Do not pass a memoized list card an INLINE arrow (`onDelete={() => performDelete(item)}`) — it hands every row new props on each render of the page and defeats the `memo` outright, which is the whole reason the card is memoized. The card takes its own item back (`onDelete: (item) => void`) and the page passes ONE `useCallback`'d handler; a plain function declared in the page body is just as bad as the arrow, so the handler itself has to be stable. This bit the logbook, crew and aircraft lists independently
- Do not put a `backdrop-filter` (`backdrop-blur-*`) on a surface whose backdrop is a FLAT colour — blurring a uniform field returns that same field, so it is pixel-identical to no filter while still forcing a backdrop root, a readback and a blur pass every frame the layer is painted. The dashboard's widget cards each carried `backdrop-blur-sm` over `bg-background`, which has no gradient and nothing behind it (the blocks are stacked in one column, so they never overlap). Glass surfaces, the chrome fade and the modal backdrops keep theirs — those sit over real, moving content, which is the case the filter exists for
- Do not hold gesture bookkeeping in React STATE when nothing renders it. The calendar kept `swipeStartY` / `isSwiping` / `hasTriggeredSwipeStart` as state and read them only inside its touch handlers, so putting a finger on it re-rendered the whole grid — 42 day cells, or 84 in dual mode — up to three times before anything visible happened. Refs, and the same for any drag box that can't move mid-gesture (`fast-scroll` caches the rail's rect for the drag's duration rather than reading it per `touchmove`, while that same drag is driving `scrollToIndex` on a virtualised list)
- Do not do a gesture's work per POINTER EVENT — pointer events fire faster than frames (120Hz+, and coalesced besides) and nothing can show more than one position per frame. `GlassContainer`'s press-follow, the nav drag lens and the signature canvas each accumulate the latest point in a ref and apply it in ONE rAF pass. Within that pass, every layout READ comes before any WRITE: the drag lens used to write nine `left`/`top`/`width`/`height` values and then read a rect for the spotlight, which forces a synchronous layout flush on every event of the one gesture that has to feel stuck to the finger
- Do not accumulate a signature stroke in React state — `signature-canvas.tsx` keeps the in-progress stroke in a REF and repaints once per frame, handing React ONE update when the stroke ends. As state, every point copied the whole array, re-rendered, took a `getBoundingClientRect`, forced a style flush via `getComputedStyle`, and redrew every stroke — so the cost per point grew with the stroke and the line visibly trailed the finger. The box and the resolved colour are cached for the stroke's duration; neither can change while a finger is down
- Do not leave a `setState` in a rAF loop unguarded when the value it writes changes slower than the frame rate: a 60fps loop driving a MotionValue is free, but a whole-seconds label it also writes must compare before dispatching, or it schedules ~60 renders a second for 59 non-changes
- Do not run a clock, poll or subscription that a keep-alive page owns without gating it on that page being the ACTIVE route. The dashboard's legality panel ticks at 1Hz to drive one countdown; the dashboard is mounted forever after its first visit, so ungated it re-rendered the whole requirement grid every second for the rest of the session while the user was somewhere else entirely. Gate on `usePageActive` AND on there being something to tick for — the countdown only exists while rest is outstanding, which is most of the time not at all
- Do not answer "is anything queued?" by reading a table — the sync trigger manager polls that every 10 seconds for the whole session, and `getSyncQueue().length` deserialised every pending row to compare a number against zero. Use `getSyncQueueCount()`, which counts off the index
- Do not decide a `useBackDismiss` release is safe at the moment it is SCHEDULED — check at the moment it FIRES, against the shared marker stack (`lib/utils/history-markers.ts`). The release is deferred by a task precisely so other things can happen in between, and one of them is another overlay pushing its own marker: `history.back()` takes whatever is on TOP, so the outgoing dialog popped the incoming one's entry and the incoming one dismissed itself. That is what made a LogTen import report itself cancelled a moment after its review dialog opened. Two dialogs handing off in one commit is the ordinary case, not an exotic one — the import status dialog does it to every review modal it opens
- Do not release a `useBackDismiss` marker without checking the URL is still the one it was pushed at. `history.back()` only takes the marker back while the marker is the TOP of the stack; if something navigated in the meantime — the sidebar's close-on-`pathname` effect is exactly that shape, a route change tears the overlay down — the marker is buried one entry below the new page and the `back()` undoes the navigation. A buried marker is left alone: it is a duplicate entry for a page the user was already on, which is invisible, where undoing a navigation is not
- Do not let an overlay rely on Escape alone — on Android the back gesture is the other half of the same intent, and without `useBackDismiss` the router navigates and the overlay (portalled to `document.body`) is left over whatever page arrives. Every dismissal must go through the hook's `dismiss()`, and an action that navigates has to run as its FOLLOW-UP: closing first and popping the marker entry on the way out issues the `router.push` while our own `back()` is still queued, and the back then undoes it
- Do not give a scroll handler ANY work that isn't per-frame cheap, and never let one write React state above the component that needs it. The logbook's list runs one rAF-throttled listener whose only job is the calendar sync; `topFlightDate` is pushed into state only while the calendar is actually OPEN, because the calendar is collapsed to `height: 0` rather than unmounted and updating it while stowed re-rendered a whole month grid per card scrolled past, for something nobody can see
- Do not let a full-width page (`useMainPanelFullWidth`) take the sidebar toggle's main-width lock — it has no main width to hold, and the inline `max-width` capped the FDP chart at the split's main width for the length of the push
- Do not leave a control above an overlay's backdrop taking taps while the overlay is up — the shell's header sits above the phone sidebar's backdrop and is `inert` while the sidebar is open (`useIsOverlaySidebarOpen`). And do not hide the calendar's date selector when the month/year picker opens: the picker REPLACES the grid in the same box, under the same selector, so the panel's height does not move
- Do not leave a sign-out (or any action that awaits a network round trip before its first visible change) silent until the round trip returns — change its label on the TAP, and bound the wait (`flushBeforeSignOut(maxWaitMs)`)
- Do not put the detail CONTENT back into `useDetailPanel`'s value — only the shell renders it (`useDetailContent`), and every kept-alive page reads `useDetailPanel`, so content in that value re-renders all of them on each `setDetailContent`
- Do not read a size in a ResizeObserver callback off an element that is not one of its entries — another callback may have dirtied the page, and the read forces its layout (95ms at 4× on the logbook's first visit, the calendar's day width). Observe the element itself and use its entry
- Do not copy the A–Z rail, a pinned Favorites / Recent group, a wheel sheet's Cancel | Save shell or a form's Cancel | Save header pair into a page — `useAlphabetRail`, `PinnedSection`, `WheelSheet` and `useCommitActions` are the one copy each
- Do not hand-roll a spinner — waiting is one thing and should look like one thing. `PageLoading` is the route-level state (every `loading.tsx`, the keep-alive Suspense fallback) and `PanelLoading` is the detail-panel one, both in `components/ui/page-loading.tsx`. The aircraft, airports and crew pages each carried an identical copy of a `border-2 border-primary border-t-transparent` ring, so waiting for a pane looked like a different kind of waiting depending on which tab you were on
- Do not size the mobile bottom pill from `PILL_HEIGHT` — it is `MOBILE_PILL_HEIGHT` (60 against the desktop 44; `--chrome-bottom` clears it with 20px to spare). They are not the same control: one is a row of text tabs in a dense header, the other is the phone's only navigation, aimed at with a thumb
- Do not give the bottom bar a squarer corner than a stadium — `MOBILE_PILL_RADIUS` is half its own height, the same rule the 44px controls follow; it is a separate constant only because the bar is a different height. A third-of-the-height radius was tried (the proportion the reference tab bars use) and rejected on the look: what reads as a squircle there is CONTINUOUS CURVATURE, not a smaller radius, and a circular arc at that radius is just a rounded rectangle. Drawing the real thing needs `corner-shape`, and a corner shape one engine falls back from would leave iOS and Android with different bars
- Do not give the gravity blob a colour of its own — it is `--on-surface-active`, THE selected-thing fill, shared with an action button's active state so the nav and the header say "this is the one you are on" the same way. It must stay a mix of two OPAQUE colours: any translucency shows up as the blob letting the page through, which is the one thing it must not do
- Do not put `--primary` on `--on-surface-active` — a 32% tint of a colour is the same hue at a similar lightness, which is exactly why the active action button read as barely selected. The label is `--on-surface-active-fg`, the primary pushed AWAY from the fill (lighter on dark, darker on light) so it still reads as the accent
- Do not float a calendar panel over content that is not scrolling under it on purpose — the page reserves its height (`onNaturalHeight` → a spacer on `PANEL_MOTION`, with `overflow-anchor: none` on the scroller), or what sits beneath reads through the glass between the day numbers
- Do not give a page its own copy of the calendar's wrapper — `CalendarPanel` is the one presentation, and the logbook and the dashboard both render it. They drifted into looking like two different calendars once already (radius, width, glass, dual month, and a duplicate month label in the dashboard's action bar)
- Do not derive the calendar's dual/single mode from a ResizeObserver on the page — read `usePanelDualMonth()`. A measurement lands a frame behind the resize, and in that frame the calendar renders the outgoing mode at the incoming width (the "flash" on the collapse)
- Do not scroll a dynamically-measured virtual list by asking the virtualizer where a row is — every offset it can give you is built from `estimateSize` for the rows it has never measured, so `scrollToIndex`/`getOffsetForIndex` are wrong by however far the estimate is off. `scrollToIndexSettled` scrolls roughly, then MEASURES the row in the DOM and corrects by the difference, which is exact
- Do not animate the gravity blob in the SIDEBAR — it is placed instantly there. The list's metrics re-measure as a route settles and as the panel morphs, and each re-measure was a chance for the spring to re-fire (the "flashes twice" report)
- Do not carry a flight's OOOI times, takeoffs/landings, signature, lock or import/sync stamps into a derived flight (`deriveFlight`) — those are the record of a specific flight having happened, and copying them forward fabricates a logbook entry
- Do not judge a virtual list's scroll convergence by `virtualizer.scrollOffset` — it is written by the scroll listener, so reading it in the same tick as `scrollToIndex` always says "unchanged" and the retry loop gives up after one pass
- Do not give a highlight more than 2px of its control round it — the nav bars (a 56px tab in the 60px bar, 40px in the 44px pill) and `SegmentedTabs` (`p-0.5`, `h-10` segments) keep 2px, so a highlight fills its control but for a hairline (the owner, Nov 2026: at 4–6px a highlight read as a smaller thing floating inside it). The dashboard's period is a header control (`HeaderControl` + `HEADER_BUTTON`), not 24px solid accent pills
- Do not size the floating controls or the desktop nav pill independently — they are one 44px family (`CONTROL_RADIUS` 22 = half the height, so a pill stays a stadium — the bottom bar follows the same rule at its own height, see `MOBILE_PILL_RADIUS`), the header row is `h-13` to match, and `--chrome-top` is derived from them. They were 56px, which read as oversized next to the platform's own chrome on the same iPad
- Do not print a four-digit year in the logbook's month label — in dual mode ("Jul – Aug 2026") the left action group grew far enough to reach the centred nav pill
- Do not bring back the three-panel month carousel. It measured its container height from a ref taken "at rest" that had never been taken on the first entry into dual mode, so the calendar collapsed to 8px, and its end-of-animation handler tested `dataset.animAnchor` against `data-anim-anchor=""` — the empty string, which is falsy — so it never recovered. A dual step moves the pair by TWO months, so there is nothing sliding across to animate
- Do not compensate the list's scroll when a floating panel OPENS or CLOSES — that push is the whole point of `overflow-anchor: none`. `absorbSpacerDelta` is only for the calendar changing SHAPE while already open, and that commit must also drop the spacer's transition, or an eased spacer drifts against the one-shot correction
- Do not put a JS spring (framer `type: "spring"`, a damped oscillator, a rAF physics loop) on any motion — use the tweens and curves in `lib/motion.ts` (`SPRING` / `EXIT` / `POP_SPRING` are tweens, `PANEL_*`, `TAP_*`, `EXIT_MS`), or the matching CSS variables
- Do not animate a layout or paint property (`width`, `height`, `top`, `left`, `margin`, `box-shadow`, `border-radius`, `filter`, `backdrop-filter`) — `transform` and `opacity` only; a bar is `scaleX`, a lift is a shadow layer's opacity, a height is set at once, and anything the sidebar pushes moves with `usePushShift`. The documented shape reveals (Motion rules) are the only exceptions
- Do not set an inherited custom property (or toggle an attribute a rule turns into one) on an element that holds the pages — `.header-regions`, the app shell, `<html>` — when only the header reads it: it restyles every element of every kept-alive page. `--main-panel-w`, `--header-main-w` and `--detail-pill-clear` live on the shell header (`.header-regions > [data-shell-header]`); on the area, the sidebar toggle restyled ~1,370 elements twice
- Do not draw the sheet's fillets while a large title stands over the sheet (`data-title-open-*` hides them), and do not put the shell header's fillets above its row — they covered the sheet's corners as it docked and crossed the flying title
- Do not lay a square cover over the top of a `.page-sheet` before its title has docked — the brief's tabs' strip (`[data-page-tabs]::before`) hid the rounded corners on the way up; it is drawn only once the scroller is `data-sheet-docked`
- Do not start the detail's header region on the divider (`pl-7`: the main region stops 12px short, so 28 is 16px past it): a title with no button beside it lands where it stood in the page and goes STRAIGHT UP, never out to the panel's edge (the owner's iPad, 27 Dec 2026)
- Do not spread a title's rise over a dock longer than the rise itself (`LINE_UNDER_PX`, `pathAt`) — "A21N" lagged its page and "Last flown …" ran into it
- Do not let the sheet's edge go when the title docks, or draw it two ways — docked it is the mouth's `.sheet-corners::after` (the `.page-sheet`'s own inset shadow, same box and radius, dropped under `[data-sheet-docked]`), undocked the sheet's own; and read the dock distance off the boxes, never `offsetTop`
- Do not slide the SHEET on a tab switch, or fade the arriving page's box under a page with a large title — only its content slides (`[data-tab-slide]`, `.page-tab-*`), from the side of the tab chosen (`tabDirection`), and a new tab-bar link keeps `data-nav-tab`
- Do not return from `useCalibratedRowHeight` without publishing the height when the remembered guess was exact — whatever waits for `rowHeight > 0` (the logbook's open at now) never runs; skip only the re-measure (`heightChanged`)
- Do not fade either header on a tab's fade — the new one is solid at once and the old one's copy is held whole for half the crossfade, then dropped (`.header-swap-out`); two half-transparent headers dipped the band and the buttons
- Do not let the phone's detail overlay re-read the route while it leaves (`DetailPanelContent`'s `held`), or animate a page under it when it leaves with a route change — it fades on top (`detail-route-leave`, z-100) and `KeepAlivePages` stands down
- Do not let a press on the search field's magnifier or padding blur the input (`onFieldPress`), and do not make × close the search — it clears and stays open, editing; ← closes
- Do not observe a chart's width in a passive effect, or set its first width as an ordinary state update — observe in a layout effect and render the first width with `flushSync` (`DutyTimeline`), or the page paints a frame of empty chart; and do not read the pointer's instant back off a whole-pixel `scrollLeft` after placing it (`placedRef`)
- Do not leave the lists the non-kept-alive pages read (the logbook, roster, currencies, notes) unread until such a page mounts — they are warmed at idle (`warm*Cache`, from nav-pill's idle prefetch), or FDP arrives empty and then fills
- Do not let the Update button wait silently on a worker that may never come — collapse the banner, toast, and reload on takeover, activation, a 4s fallback, or at once with nothing waiting
- Do not give a fast-scroll label a fixed width narrower than its text — a year ("'26") bold and scaled ran off the screen; the items are `min-w-5` and the logbook's year rail sits 6px inside the edge, over the cards' own right padding (`RAIL_CLEAR_CLASS`, `pr-6` — the A–Z lists' rule). Do not give the logbook's cards a column OUTSIDE them for the rail again: they were 20px narrower than every other list's (the owner, Dec 2026); the context preview takes the same padding (`railClear`)
- Do not inset the calendar panel from the sheet or give it a colour of its own — it is the top of the sheet (`.calendar-sheet`)
- Do not start an entrance animation from an effect after mount, or run one on a cold boot or a resume — decide it during render from a CHANGE of state (`overlayArrived`, `Disclosure`'s `opened`, the calendar's `phase`), and give a keyframe entrance `backwards` fill
- Do not leave `will-change` on an element at rest — set it when the motion starts, clear it when it ends
- Do not mount the whole flight form in one commit — the sections under the first screen mount in `LOWER_STAGES` commits a task apart (`lowerStage`); keep the visible-or-not decision in the first frame's rAF (before it paints) so nothing pops in on screen, and do not defer when the restored depth is past `LOWER_DEFER_MAX_DEPTH_PX`. And do not let the form's live query hand back a fresh copy of the same write (`sameWrite`) — it re-renders the whole form on every open
- Do not pass `CalendarPanel` inline handlers — it is memoised, and the logbook re-renders on every selection; its callbacks are stable (`useCallback`, state read through refs)
- Do not read a record, wait, and write it back outside ONE transaction — a store write goes through `inOneWrite`; anything between the read and the put is another writer's edit lost
- Do not let opening a flight write anything — a figure the form derives belongs in its baseline (`settledBaseline`), and a new derived field in `FORM_DERIVED_FIELDS`
- Do not let anything automatic (a repair, an enrichment, an import, a lookup) write a signed or locked flight, or leave the form editable over one — `SealBar`'s Unlock / Edit is the pilot's own act
- Do not assign a picked airport, aeroplane or crew card with a bare `updateFlight` — `lib/utils/assign-to-flight.ts` writes what follows from it
- Do not decide a sector is unflown by its date alone in the import — an OUT or IN on it says it flew
- Do not stamp an OUT "now" without today's UTC date, and do not date a derived leg by the day its source LEFT
- Do not place a flight with no OUT and no schedule in a duty — `flightInstantMs` answers noon for a missing time
- Do not act on "whatever is open" after an action on one row — compare the ids first
- Do not say a search found nothing while the table it searches is still loading
- Do not record a diversion by overwriting the arrival alone, or give a diverted leg's delay to the leg after it — `diversion` keeps where it was going, and its schedule was to somewhere else
- Do not give a diversion's extra sector an allowance of its own — it counts like any other against the ordinary maximum (the owner's ruling), and the schedule's wording on a diversion has not been read, so do not quote it
- Do not put a flight card action that belongs to ONE leg in the card's title bar — on the leg (`DivertLeg`, `OooiNow`, Open); the title gives way to it on a 360px phone
- Do not put hours from before this logbook in a recent window, the 90-day recency or a duty limit — they are totals only; and do not count PIC U/S as certified on the co-pilot's own signature
- Do not add a second way to name an aircraft's type for a breakdown — `aircraftTypeResolver`
- Do not only ADD what a schedule report holds — what it no longer carries is withdrawn (`planRosterDuties`), and never on a day it could not read, for a duty the pilot wrote or changed, or against a newer report
- Do not match a report's simulator sessions one at a time, or by start time before every code is paired (`pairSimSessions`)
- Do not finish an import that changed the roster with counts alone — the days are listed (`rosterChanges`)
- Do not give a simulator day an FDP, a flight tile or "Off Duty" while it runs — it is chosen like a standby, with its sessions
- Do not say or draw an FDP as exceeded when a leg's IN is missing — `duty.unlogged` / `DutyBlock.unlogged` first; and do not offer NOW on a leg an hour past its landing
- Do not fill or change a logbook's past figures because a switch or a rule changed — count the gap and let the pilot fill it, with an Undo (`autoFillGaps`)
- Do not read "recent" off the logbook without leaving the roster out (`recentlyFlownKeys`), or export a flight nobody flew (`isLogged`)
- Do not put a captain's signature on a sector they were not shown, one already signed, or a locked one (`signFlights`)
- Do not show the 12-month limit off a logbook younger than a year without saying where it starts ("Counted From", the Limits card)
- Do not write a guessed sector time without saying it is one, look a flight up unasked, or let Add to Roster refuse a duty that is not legal — it says so, the pilot decides
- Do not add a report's duty beside the same one put on by hand (`isSameDutyByHand`)
- Do not print a figure in the PDF logbook that the Summary would not give (`entrySum`), cut one to fit, or leave a page without its brought forward
- Do not put another crew member, a company code or a UTC time in the roster shared with home, or call a day "Off" because nothing is known about it
- Do not let the Legality Check's panel, drawn once more as it leaves a phone's screen, put its what-if back on the chart (`takeResult`)
- Do not take the commander's discretion off the FDP or the rest it covers, let it cover more than 3:00 / 2:00 or a duty still to be flown, or draw a covered duty red — amber, the figures as they are (`isCovered`)
- Do not put the crew, the hours or the counters back between the times and what finishes a flight (PF, approach, signature), and do not make the pilot type a runway the app knows
- Do not lead a one-line currency tile with an amber "Not Logged" while an expired document is what made its edge red (`currenciesBySoonest`: gone first)
- Do not put two figures side by side at a tile's foot without checking 360px with a 12-hour clock and five-character figures ("+10:25" ran under "58:30")
- Do not count a ground duty with times as zero, or give it an FDP — it is duty in full (`groundDutyPeriods`); and do not leave one beside a flight it runs into as a duty of its own, or the gap reads as a rest too short (`joinGroundDuties`)
- Do not delete a flight that was cancelled after the report to record it — the duty goes with it; `cancelFlights` keeps the hours as a `CNX` ground duty
- Do not read sectors that run on from a duty as a duty of their own in the Legality Check, or ask it on the roster's schedule while a duty runs late (`runOn`, `dutiesAsRun`)
- Do not place a stated report on the clock by hand (`> out ? − a day`) — `reportMinutesOf`; and do not write a report time on an extra sector (`sectorFields`' `runsOn`)
- Do not read a rostered sector's length off its `blockTime`: it is "00:00" until flown, and para 14(2) then missed a long one
- Do not answer "legal" from the changed day alone — read the whole roster the change leaves (`checkLegality`), days off and para 4 included; and do not report a problem the roster already had as the change's
- Do not ask a pilot for a debrief, or for a time in a clock the form does not name — Report and Last In, SGT or UTC for the whole form, the other clock under each
- Do not add a limit no paragraph contains (a "13-hour single duty"), and do not merge two standbys across the hours between them
- Do not write a report's document date over a later one the pilot typed, or move an expiry without saying so in the import (`documentChange`)
- Do not mark a document's date "typed by hand" (`lastUpdatedFrom: "manual"`) for an edit that did not change the DATE — a longer warning then kept the next report's date out
- Do not give a report time on Zulu alone, or on a layover in Zulu and Singapore alone — `reportLocal` says where it is and which day
- Do not take "Today" for a flight's date off the device's calendar — a flight is dated in UTC (`DatePicker`'s `utc`); at six in the morning in Singapore they are a day apart
- Do not print an FDP past the moment a leg that was never logged was due (`unloggedFromMs`), or date a document's expiry by the day after its last valid one
- Do not call a day "Nothing rostered" for home when the pilot landed away in its first hours — away by the END of the day is away
- Do not put leave or a day off on the roster beside the duty it is instead of — say what is rostered then and take it off with it (`dutiesOnDays`), by the day at HOME, never silently
- Do not offer a "This Year" or "This Month" by that name alone — name it, and offer the one just finished: on the 1st it is empty
- Do not change another sector because one was changed — offer it (`AlsoSectorsNote`), and never one flown before the change
- Do not write a second airport-notes or defects field — `own-notes.tsx` is the one the briefing and both pages use
- Do not read a flight's IN as `inTime || scheduledIn` where it is off blocks — `expectedIn`: the scheduled IN can be before the OUT, and "the next day" then makes a 24-hour flight
- Do not move a rest (a late duty, an estimate) without judging it again — `restWhenReleased`; its minimum depends on how long the duty before it ran
- Do not match an imported sector to a flight by an equal UTC date alone — midnight UTC is 0800 in Singapore (`acrossMidnight`); and write the report's `date` with its times, never let the store work one out from them
- Do not move the rest of a duty because one flight was retimed — offer it (`RetimeNote`)
- Do not store a date or time in anything but UTC, or give `ScheduleEntry.timeReference` another value — convert where a report is read, and add its clock to `utc-storage.test.ts`
- Do not read a report's "Generated on" as UTC (it is Singapore's clock), or call a sector flown because its DATE is not after the report's (`isPlannedRow`)
- Do not count a period back from the phone's date — `todayIso` is UTC
- Do not work out a roster's findings anywhere but `rosterFindings`
- Do not take the minimum rest as the line between two duties — `DUTY_BREAK_MINUTES`; a rest too short has to exist to be said
- Do not read `scheduledInMs` for when a flight gets in — `expectedInMs`; the scheduled IN is for the schedule
- Do not print an airport's `city` to a pilot — `placeName`
- Do not seed state from the preferences at mount (`useState(() => display.…)`) — they load after the first render; keep the pilot's choice in state and fall back to the setting as it stands
- Do not select a row for a tablet by an effect of your own — `useOpenBeside`: once per visit, never over a pick, never explicit
- Do not compare two queue rows by `Date.now()`, or drop a purge because the record's create is still queued — an unanswered push may have landed
- Do not keep a sync write from being a CREATION because it is typed "update" — a derived id is written from base 0
- Do not leave an expiry to the page that shows it — add it to `letGoOfExpired`; and never purge a route's newest briefing
- Do not give a page used once a month a sidebar row — a row on the page it belongs to, `PAGE_PARENT`, `useParentBack`
- Do not read a TAF line's `conditions` or `stated` for a time later than its start without `broughtBy` — a BECMG since may have cleared it, or left it standing
- Do not match a SIGMET's area against the plan's waypoints alone, or gate one that draws an area by its FIR; and take a flight's FIRs from `firsOf`, never the nav log's boundaries by themselves
- Do not start a blank time at 00:00, write `startOf`'s answer unasked, or let the keypad save dashes; and do not remount the time picker between two times (`step`)
- Do not take anything off a flight in the form without `withUndo`, give its date a Clear, or remove a stored signature before the new one is saved
- Do not count a takeoff or landing against an airport with no position without passing what is logged — a gap in the airport table is not a flight nobody landed
- Do not render a new record's form in the slot of an open one without a `key` — React keeps the open one's state
- Do not call the end of civil twilight "sunset" — "night from"
- Do not render the open record in the panel and the overlay as two copies, or anywhere but the one portal (`detailHost`); a turn of the phone loses whatever is half done on it. Its slots come before it in the tree
- Do not give a sheet or full-screen surface a height the phone has only upright — look at it at 844 × 390 too (`sideways:`)
- Do not take a flight's figures off with a change of type and say nothing
- Do not wait for a selection to CHANGE to make room for the detail panel — `onRecordOpened`, on the tap; and a page whose + puts a form in the panel with nothing selected calls `showDetailPanel()`. On an iPad held upright with the sidebar open a tapped row lit and nothing opened, and every New form was out of sight (27 Dec 2026)
- Do not believe a source's arrival that is the schedule over again (`estimateDutyIn`): off blocks late, the IN is the OUT and the flying
- Do not leave a page's checks or notes without a way to them in the sidebar, or call them "Notes": that is the page of route notes
- Do not judge a document by the duty's REPORT alone: a duty that lands after midnight at home on its last valid day is flown on an expired one (`sectorPast`)
- Do not let the device's own record of who is signed in run out, or delete itself: offline it is all there is
- Do not put a signature on a flight without the figures it was put to (`figuresToSign`)
- Do not keep a name of our own for an airline airport: the script takes OurAirports' (Hong Kong was "Chek Lap Kok International"; 996 were old, 27 Dec 2026), less an air base it shares or a note in brackets; what a pilot still calls it goes in `otherNames`. And look at what it ADDS: the source holds a joke row (`XXXX`, North Pole Santa Airport)
- Do not compare two flights' types as the lists spell them — `normalizeAircraftType`: a day ahead one says "32N", another "A20N"
- Do not draw a runway with no thresholds while the live list is still out (`settleRunways` leaves it out where the airport has others)
- Do not draw a row that opens without words in it: a brief's wind row after the flight, with no report held, was an arrow alone (`forecast`, `end-page.tsx`)
- Do not edit `airports.min.json` by hand for an airport OurAirports has — run `scripts/update-airports.mjs`; and never leave one IATA code on two rows unless it moved on a date (`IATA_REASSIGNMENTS`)
- Do not add a helper line that explains a label, a control or a calculation — only a figure, a warning, or why something is missing; and do not describe a settings section in its row, show what it is set to
- Do not date a day off by an instant of it, or in UTC — `DayOff.date`; and do not call `analyseDaysOff` without the pipeline's `heldDates`, or a Backup day is a day off again
- Do not treat a Backup day as a standby anywhere — no standby colour, hours, activation or "On standby"; it is a free day (`dutyType: "backup"`), read through `asRostered`. And do not call a roster illegal because of one: a caution, "if Backup is used"
- Do not print on a page what the control beside it, or the row over it, already says — the flight on a brief's section under the sector switch, a timezone under its local time, a count over an All Flights row, a condition that was every hour
- Do not answer "next day off" from the chosen duty — from the instant read (`coming`)
- Do not place a frequency with no waypoint by its FIR alone — by where the pilot wrote it; and never drop one because another was changed
- Do not read "today" for a calendar off the phone's date — `useCalendarToday`, the clock its days are laid out in
- Do not print a stored ICAO code or route anywhere, the brief and exports included, without `useAirportCode` (`brief.code` / `brief.short` on the Flight Deck); and never put `text` over words the app did not write
- Do not show the brief's times in Zulu to a pilot on Local (`formatInstant`), or its date on another clock than them; a NOTAM's validity stays Zulu, beside its own UTC schedule
- Do not let a report undo a roster entry imported after it was generated — an entry with no `reportAt` (all from before Dec 2026) is heard from at its `importedAt`
- Do not give a page's grid an implicit column (`grid` alone): a row that will not wrap widens it past the screen — `grid-cols-[minmax(0,1fr)]`; and look at a new page at 317px wide
- Do not look a brief up by its id alone — `getFlightBriefing`: the OFP and the logbook can number one leg differently; and never save one without saying where it can be seen
- Do not write a check's correction by itself, add one off a rule of thumb, or loosen one without running it over the owner's real flights (`flight-check.ts`)
- Do not cap an open Flight Deck card's width, or lay its contents out by the screen — by the card's own (`useCardWidth`, `@container/card`)
- Do not read an airline off the online list alone — the bundled one is the base, the online one laid over it (`mergeAirlines`)
- Do not read the source's page MARKUP — `pageData`; and do not let a page that lost its data answer 404
- Do not list a route's flights by the timetable's day key — by the instant beside it: 0650 at Changi is the UTC day before
- Do not show an average delay without saying which way, or where nothing has moved — "0m" there is not on time
- Do not write a photo's planned times over a flight's schedule, or anything of a photo's but its times — `photoSchedule`
- Do not read where a level changes off the nav log's level column — a point is printed at the level it is reached at (`cruise[].at`); and do not convert an FL to metres: they are said as filed
- Do not show the first frequency on the plan as the first contact, or the Route page without its After take-off row
- Do not give the brief page an import of its own — `importBriefingFiles`; and do not open the last PDF read
- Do not write an Undo that puts back only the field that was tapped, or puts it on whichever flight is open: the figures it made go with it, on the flight it was tapped on (a photo's Undo on the iPad wrote the old times onto the next flight)
- Do not pin a figure for having been touched — only for differing from what the app works out
- Do not leave a flight worked out while an airport was still being written to a new phone: `recalculateStoredFlight` works it out again once the table is in
- Do not let one tick (or its absence) decide the company's times and the pilot's PF together, or remember as turned down what was no question — `takenAnyway`
- Do not read a stored time, registration or code with `??`: a blank is `""` (`||`)
- Do not pick between two crew cards a cut name could mean, or match the pilot's own name whole against the crew logbook report
- Do not show the pilot their own last sector as the aeroplane coming in — on a turn say who takes it on after them; an inbound is for an aeroplane they take over (`inboundLeg` / `handsOver`), the second pair of a four-sector day included
- Do not turn the Flight Deck to the next duty as the last leg goes on blocks — when the rest from it commences, on the timeline and in the default alike (`choosableOf`, `justFlown`)
- Do not write one of an airport's codes without the other and the offset, or a crew name without the id that is theirs (blank where there is none)
- Do not match a roster's crew by name before staff number, or a card by a bare surname (`cardForMember`)
- Do not drop a token of a METAR or TAF because the app does not read it: it is the pilot's to read (`Raw.said`)
- Do not say an aeroplane is "Not assigned yet" on one page where another has it expected (`useComingAircraft`); and do not read the weather of a flight with no brief at its schedule where it is known to be late (`FlightHead.expected`)
- Do not let a report change PF / PM or the role on a flight ahead unasked (`ASKED_AHEAD`): the schedule report says neither
- Do not file a note for a flight an older report left alone: nothing changed and there is nothing to do
- Do not only ADD the crew a report lists: who it no longer lists comes off (`mergeReliefCrew`), asked first on a flown flight where no report is known to have put them on
- Do not finish an import that wrote over a flight's times or crew with a count (`flightChange`); and write a list a diff carries from its `value`, never its words
- Do not ask a pilot to check a time they stamped because tracking agrees with it (`trackedStateOf`)
- Do not choose a label for the room it has by the SCREEN where the row can stand in half of one (`@container`, `PhotoTimesRow`): an iPad held upright cut "Read Times from Photo"
- Do not call an alternate's weather nothing where its own report is below its minima (`reported`), or show a take-off slot on a flight that has left (`slot`)
- Do not give one ILS a line for each part of it, or light it where the plan is on another aid; and do not list the way down under Step Alts (`cruiseSteps`)
- Do not judge a NOTAM by its title alone where it names the runway and approach planned (`approachChange`), or take a bulletin's three months for its hours (`weekTable`)
- Do not say "nothing significant" of airports along the way whose NOTAMs were not read (`shutEnRoute`), nor call one shut where its runways are not known
- Do not read a closure's hours off its text unless they stand beside it, or call one shut all day whose hours are there; and run a new wording over every closure in the register, at an hour it is shut and one it is not
- Do not offer or list a runway without `useRunwaysShut`, or say one is OPEN: the register is as old as its last bulletin
- Do not cut a NOTAM's headline before the thing to do in it: a frequency, an exit (`contactOn`)
- Do not add a form with a Save without `unsaved` (and `onKeep`, writing the record alone): what was typed must not go with the panel unsaid; and do not pass it for a form that has only been opened
- Do not show "none yet" off the rows left under the pinned ones, a "Select a …" beside an empty list, or an empty page that names a thing to do without its button
- Do not leave a pilot on a flight that is not theirs after an import where theirs is ahead on that route (`afterImport`); and do not open a brief's own flight from an import by hand
- Do not hold what a NOTAM or INTAM says of a runway to the one the OFP plans — `aboutRunway` for the one shown; and do not let the wind favour a runway that is shut
- Do not take the plan's "TOD" as the start of the descent without `topOfDescent`
- Do not cut a menu row's name for its value, or give it a chevron
- Do not make one reading on a page wait for another that may be slow (Last Sync stood blank behind the photo reader's check)
- Do not read the phone's zone for anything a pilot reads (`getHours`, `getDate` of an INSTANT, `resolvedOptions().timeZone`, a formatter with no `timeZone`) — UTC or home base's, `home-clock.ts`; a calendar cell's plain local `Date` is not an instant. And do not put an airport's zone back as a column of the flight form
- Do not leave an SGT time unnamed beside text that is in Zulu
- Do not zoom the FDP timeline about its `scrollLeft` — off `centreRef`: a whole pixel is hours of a zoomed-out chart, and nine presses of − read 1810 at 1520, "On Duty" in another leg
- Do not put a border back on a card but through `border-card-edge`, a coloured stripe down a card's side, a caption in capitals, or a sheet under a page that is not the Flight Deck, the Logbook or the brief
- Do not write a corner on a row of a list: `--tile-corner`, by its place (`tile-stack`, `data-tile-row`); and a preview that grows out of a row starts from the row's own corners (`cornerOf`)
- Do not animate a pull with anything but the scroller's own transform, or ask the browser's name for it: a bounce of its own shows in `scrollTop`
- Do not set an attribute on `<html>` for a page by its mount alone: a kept-alive page stays mounted behind every other (`useFlatGround`); and check a look by walking FROM page to page, not by loading each one afresh
- Do not put a signing link's secret after a `#` again (a message app's preview card loses it), let it by itself open anything, keep it or the staff number in the database, or let `/api/sign` read, write or name anything outside that link's own flights; and count a try before comparing it
- Do not pass on anything from the signer's page unread: `readSignature`, `cleanLine`, on the server
- Do not sign figures the signer was not shown (`digest`), or drop a flight they marked wrong because the page was reloaded
- Do not write what a signer changed onto a flight, or tell the pilot of a flight simply signed as something to do: a change is theirs to accept, and `accept.ts` is the one way in
- Do not say who flew by printing the name again: PF / PM beside the two pilots; and do not let two facts that belong together stand in different columns of a signer's card because one before them was blank
- Do not focus a field with `preventScroll` on a page of its own scroller without bringing it over the keyboard
- Do not run the app's machinery on `/sign` (`isSignPath`), or lay a full-screen surface there clear of a sidebar that is not there (`SignatureDialog`'s `alone`)
- Do not refresh `useSignRequests` with a bare `mutate`: it asks whichever reader mounted first, which may only be listening (`refreshSignRequests`)
- Do not save a signature without a licence number, in person or by link; and do not lose the drawing to ask for one
- Do not show what a NOTAM asks without its NOT, reword it beyond its abbreviations, or show one ask as if it were all of them (`more`); run a change to `plain.ts` over the real packages and read every line it makes
- Do not raise a slot for an alternate or for another FIR's departures, or an airport's hours without reading them against the flight's
- Do not say what is shut when the flight is due without when it opens, where that is within half a day
- Do not read an aeroplane as still in the air off its list alone once it is due: `seenDown`; and do not give a turn a length anywhere but `turn.ts`
- Do not let a notification be about nothing the pilot must act on, say one thing twice, or go quiet because nothing could be asked: no answer is told
- Do not send a declarative push to a device whose worker has not said it reads one, or read a push from `event.data` alone
- Do not print a length on a bar that only the clock is drawing (`unlogged`)
- Do not catch a failed write with the console alone, or let a toast's Save close as if it had worked (`onKeep` throws)
- Do not import `@/lib/db` or `@/hooks/data` from anything the root layout loads (the auth provider, the sign-in page, `/sign`) — `lib/db/init.ts` and the one store it needs
- Do not turn `ignoreBuildErrors` back on, write `latest` for a dependency's version, or leave work running after a route has answered but through `after()`
- Do not mute a fact because it cannot be edited, write a selected row's tint by hand (`SELECTED_ROW`), or draw an "Add …" row of your own (`AddRow`)
- Do not hang an "Add …" that adds to a list as a capsule under it: it is the list's last row (`AddRow`); and do not box a field in a form on a flat page (the callsign's stood in a box nobody could see, 1 Jan 2027): `SettingsRow`
- Do not offer a passkey, or anything else the server holds a list of, where that list could not be read: "Unavailable"
- Do not ask for a selection beside a logbook or a summary with nothing in it, or leave half an iPad empty for a column with nothing in it (`/import`)
- Do not give a form with Cancel and Save a title longer than "New Currency": at 360px that is all the bar has
- Do not let an action that fires on the lift leave its click behind: what it removed has moved, and the click lands on its neighbour (`swallowClick`)
- Do not draw a button under 36px without `grow-hit` (globals.css: 44px to hit, 2px past its sides), put a runway's choices in a row that scrolls (the one picked stood cut off at the edge: six to a line, wrapping), or hold a row to one line whose second part can be long: the inbound's own flight ran off an iPad's tile (`TileRows`: the smaller part goes under)
- Do not write a read-only row of your own, or leave a choice not made blank; do not name a role by its stored word ("PICUS"): `roleLabel`
- Do not tell a pilot on a phone to use a + the panel covers: a "Not Found" carries the button; and a missing flight has no title and no camera in the bar (`drawn`, `flight-form.tsx`)
- Do not stop the FDP timeline on the whole pixel a tap's scroll ends at (`goalRef`): "8 Dec" stood at 2350Z on the 7th
- Do not write an `active:bg-…` of your own — the base rule, `press-tint`, `press-card`, `press-fade`; and do not put the base rule in `:where`, where Tailwind's button reset beats it
- Do not put `onClick` on a `SwipeableCard` with no button inside it without `openLabel`
- Do not wait for a panel on a sheet: `PanelLoading` and `PanelMessage` stand on the flat ground every panel has
- Do not set the Summary's period from another page through its context (the Flight Deck would redraw behind it) — `askPeriod`, taken as the Summary opens
- Do not give a button that shows a figure an `aria-label` that leaves the figure out, or an entered value and its hint the same ink
- Do not light a row in the list while a NEW record's form is beside it (`useCreating`): a captain stood lit beside "New Crew"
- Do not promise an alert the server may not be looking for (`usePushStopped`), or call it stopped because it could not be asked
- Do not let a form be saved while its lookup is out, or keep what one code's lookup filled in for another code
- Do not leave a watch the pilot relies on to be found off in Settings: say on the duty it is for whether it is on (`AlertLeg`)
- Do not let a line of parts ("TR119 · Landing 06:52Z · in 1h 42m") break inside one of them (`wholeParts`)
- Do not post to an address that is not a browser's push service, or leave a device registered once it is signed out
- Do not ask `isFlownFlight` (OUT and IN) whether something is an ENTRY: `isLoggedFlight`, which takes one kept as a total alone; only what needs the times (duty, rest, limits) asks the other
- Do not show, print or count a signature over figures changed since without saying so (`isChangedSinceSigned`, `certifiedMinutes`: what it was put to, and the rest not signed)
- Do not let the airport and aircraft database decide whether the logbook opens (`initializeDB`): it is opened beside, said in the notice when it cannot be, and made anew on the second launch it fails
- Do not show an empty state for a read that FAILED ("Couldn't Read Your Flights", with a Retry)
- Do not drop a sign-out the server did not hear: `endServerSession` keeps it, and it is ended at the next connection
- Do not give a `role="radio"` without its `radiogroup`, one tab stop and the arrows (`moveBetweenRadios`)
- Do not import the flight form, a flight's detail or a duty's panel straight into the shell or a page — `lazy-panels.tsx`; and do not take their imports off the Logbook page, which is what keeps them for offline
- Do not ask a question (`appConfirm`) while a Radix dialog is still up: it holds the focus and turns taps off on the whole body, and closing through its history entry dismisses the question with it. Ask once the dialog has CLOSED (`DialogClose` and its `onOpenChange`)
- Do not write a new importer without `undoable` round it, or take an import back by binning what it made
- Do not put a conflict in front of the pilot for a figure worked out, a stamp, or a note the merge kept whole (`lostValues`)
- Do not upgrade onnxruntime-web without the version in its two files' names (`engine-address.test.ts` says where)
- Do not raise `--max-warnings`, skip a check, or merge over a red one
