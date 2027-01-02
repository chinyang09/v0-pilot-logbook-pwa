---
paths:
  - "lib/settings/**"
  - "app/?app?/settings/**"
  - "components/settings/**"
  - "components/providers/preferences-provider.tsx"
  - "lib/utils/date.ts"
  - "lib/utils/tz-format.ts"
  - "lib/utils/home-clock.ts"
  - "lib/utils/shown-time.ts"
  - "lib/utils/airport-display.ts"
  - "lib/airports/airport-codes.ts"
  - "lib/airports/iata-store.ts"
  - "hooks/use-airport-code.ts"
  - "hooks/use-day-key.ts"
  - "hooks/use-flight-day.ts"
  - "hooks/use-stamp.ts"
---

# Settings, the two clocks, how a day, a time and a code are written

## Settings are the USER's; only the look is the device's (`lib/settings/user-settings.ts`)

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

## One way to write a day (`lib/utils/date.ts`)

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

## Display Preferences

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

## Controls that did nothing (the audit of 24 Dec 2026)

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

## Things to avoid

- Do not write a raw "YYYY-MM-DD" into text a pilot reads, a stored note's message included — `formatDay`
- Do not format a reference Zulu clock (beside the pilot's own, or a NOTAM's) with `formatInstant` — `formatZulu`, so a 12-hour setting never drops its Z
- Do not write hours as a decimal ("71.6h") anywhere — `formatMinutesDisplay`, the pilot's Durations format, for a total and for a row alike
- Do not parse a UTC offset as an integer — `GMT+05:30` is 5.5. `getAirportTimeInfo` read the hours only, so every Indian airport was stored as UTC+5 on its flights, half an hour out for the FDP calculator's local report time and anything else reading local time. `offsetHoursFromName` (`lib/utils/tz-format.ts`) is the one parser, `getAirportTimeInfo(tz, at)` takes the flight's instant where DST could differ, and `repairFlightTimezones` puts stored offsets right once per launch through `updateFlight`
- Do not build a date with `toLocaleDateString` or an `Intl.DateTimeFormat` of your own — every day a pilot reads is `formatDay` / `formatDayAt` / `useStamp` (`Fri, 27 Nov 26`), with parts dropped where there is no room, never reordered. Month-first crept back in one page at a time, through `en-US` formatters and the device locale
- Do not drop the year of a past day because the last one flown was recent — `formatYMDShort`; and do not call twelve months "this year"
- Do not format a clock time with `formatHHMMDisplay` — that is for durations (which always keep their colon). A point in time goes through `shownClock` / `formatInstant`; `formatClockDisplay` is only for a clock already settled (a UTC column, a wheel)
- Do not print a stored time with a "Z" typed after it, or a flight's stored `date` as the day it was flown — `shownClock`, `shownDay`; the two together, or a local 0140 stands under the day before
- Do not construct an `Intl.DateTimeFormat` per call — go through `lib/utils/tz-format.ts` (`tzFormatter` / `tzOffsetName`). — resolving locale and timezone data is by far the most expensive part of formatting, and `getAirportTimeInfo` built TWO per call while the logbook parser and the roster executor each resolve a departure and an arrival offset PER SECTOR, and the schedule parser's `normalizeTimeToUTC` resolves one per TIME TOKEN (~six a row). Cache the FORMATTER (stateless, and every caller still hands it the current instant), never the resolved offset — a cached offset pins whatever DST was in force the first time that airport was seen. Measured on 800 lookups across 8 zones: 143ms → 8ms
- Do not count days between two local midnights with `Math.ceil(ms / day)` — a summer-time change makes one of them 25 hours; round
- Do not parse a "YYYY-MM-DD" with `new Date(s + "T00:00:00Z")` / `Date.parse` inside a loop over duties or days — `utcMidnightMs`
- Do not build a date string to compare with a stored "YYYY-MM-DD" without zero-padding it, and do not hand `useDayKey()`'s whole "local|utc" key to something that wants a date — take `utcDayOfKey(key)`. Unpadded, "2026-12-3" sorts after "2026-12-22"
- Do not read "today" in a memo keyed only on data — a dashboard left open overnight froze its recency and its period. Depend on `useDayKey()`
- Do not parse a date-only string with `new Date("YYYY-MM-DD")` for a LOCAL comparison — it is UTC midnight, the previous day west of UTC. Build it from its parts
- Do not write a setting's DEFAULT into the synced `settings` record, and do not write a group as one field — a device states only what the user changed (`settingsPatch`), one field per preference, or a new device's untouched defaults overwrite the account and two devices' changes to one group revert each other. Theme, palette and custom palette are the only device settings; everything else goes through `saveUserPreferences`
- Do not count a period back from the phone's date — `todayIso` is UTC
- Do not seed state from the preferences at mount (`useState(() => display.…)`) — they load after the first render; keep the pilot's choice in state and fall back to the setting as it stands
- Do not print a stored ICAO code or route anywhere, the brief and exports included, without `useAirportCode` (`brief.code` / `brief.short` on the Flight Deck); and never put `text` over words the app did not write
- Do not read the phone's zone for anything a pilot reads (`getHours`, `getDate` of an INSTANT, `resolvedOptions().timeZone`, a formatter with no `timeZone`) — UTC or home base's, `home-clock.ts`; a calendar cell's plain local `Date` is not an instant. And do not put an airport's zone back as a column of the flight form
- Do not leave an SGT time unnamed beside text that is in Zulu
