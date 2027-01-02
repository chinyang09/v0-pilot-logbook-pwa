---
paths:
  - "components/flight-form.tsx"
  - "components/flight-form/**"
  - "components/flight-detail.tsx"
  - "components/time-picker.tsx"
  - "components/date-picker.tsx"
  - "components/also-sectors-note.tsx"
  - "components/clash-note.tsx"
  - "lib/utils/form-patch.ts"
  - "lib/utils/assign-to-flight.ts"
  - "lib/utils/derive-flight.ts"
  - "lib/utils/new-flight.ts"
  - "app/?app?/flights/**"
  - "hooks/use-draft*.ts*"
  - "app/?app?/crew/**"
  - "components/crew-*.tsx"
  - "hooks/use-crew-form.tsx"
  - "components/ui/wheel-sheet.tsx"
  - "components/ui/time-row.tsx"
  - "components/ui/date-row.tsx"
  - "hooks/use-commit-actions.tsx"
  - "hooks/use-create-flight.ts"
  - "hooks/use-creating.ts"
  - "lib/utils/clashing-flight.ts"
  - "lib/utils/draft.ts"
  - "lib/utils/untouched-record.ts"
  - "lib/utils/share-flight.ts"
  - "hooks/data/use-crew-history.ts"
  - "lib/utils/crew-history.ts"
  - "lib/utils/input-props.ts"
---

# The flight form: its order, its saving, entering things by hand, deriving a flight

## Where things are (Jan 2027)

It was one file of 3,800 lines. `components/flight-form.tsx` is the page: what
is drawn, in which order, and when. Everything else is beside it, in
`components/flight-form/`:

| | |
|---|---|
| `use-flight-form.tsx` | the form's state, whole: it calls the hooks below and hands the sections one `form` (`FlightFormModel`) |
| `use-form-record.ts` | the row, the form's copy of it, the pins; how the copy follows the row |
| `figures.ts` | what the times, airports and crew come to (`figuresOf`), and laying it over the form (`withFigures`): plain functions, no React. `use-form-figures.ts` runs them |
| `use-form-saving.ts` | the auto-save, and the flush as a flight is left |
| `use-form-times.ts`, `-lookup`, `-photo`, `-edits` (type, Clear, Undo), `-lists` (crew, approaches), `-signature`, `-pickers`, `-scroll`, `use-lower-sections.ts` | one job each |
| `flight-section.tsx`, `duty-`, `approaches-`, `signature-`, `crew-`, `time-`, `counts-`, `remarks-section.tsx` | a section each: they draw what `form` gives |
| `flight-reading.tsx`, `reading.ts` | a finished flight as a page to read, and which one is |
| `rows.tsx`, `time-rows.tsx`, `draft-fields.tsx` | the rows they are made of |
| `flight-cache.ts` | the copy a form opens on at once (`primeFlightCache`), and which fields it fills in by itself |

## A finished flight is READ, and its form is a tap away (2 Jan 2027)

Opening one from a year ago gave twenty rows of fields and a keyboard a stray
tap away. `readsFirst`: signed or locked, or more than three days
(`FINISHING_DAYS`) past its day and not entered in the last day. Then the
detail is `FlightReading`: the logbook's card, the four times (the schedule
under OUT and IN), how it was flown, the crew, the signature (an unsigned one
is signed from here), the hours, the remarks. **Edit** in the header, or
**Unlock**, opens the form for this opening (`openForm`).

- Decided as it OPENS and held (`use-form-record.ts`): signed while it is open,
  the form stays.
- A phone's pickers leave the page and come back to it: `pickingFor` says the
  form was open. No scroll is kept for a page read.
- A simulator session and a positioning sector have the form, under `SealBar`
  where they are signed or locked.

## The flight form is in the order a flight is FINISHED (24 Dec 2026)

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

## Every write is the pilot's, on the flight they mean (Dec 2026 audit)

The owner, after a photo's times went onto the return leg: "do thorough audit
to bugs like this". Everything that writes a flight was read for the wrong
record, the wrong day, and a figure changed with nobody asking. Checked first
against production (read-only): no flight there carried the damage.

| Was | Is |
|---|---|
| flicking through flights on a tablet wrote each one's figures as today's rules work them out — a SIGNED one's included | opening a flight writes nothing: what the form derives is in its baseline (`settledBaseline`) |
| an edit typed in the form's first half-second, or a NOW tapped and left at once, was lost | saved: the baseline is the row, not the form's first settled state; leaving flushes, and a flush before the lower sections are up recalculates from the store (`recalculateStoredFlight`) |
| a failed save left the form believing it had saved | the baseline is put back, so the next save sends it |
| a signed or locked flight took edits in its form | it is READ in the form (`SEALED_PROPS`: scrolls, takes no tap or focus) (since Jan 2027 the page of it, above; a simulator or positioning row still) under a bar that says why (`SealBar`): Locked · **Unlock**; Signed by … · **Edit**, for this opening only; its + and −, Swap and Add Crew are not drawn (`in-data-sealed:hidden`): they looked live. No camera on it |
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

## Entering things by hand (25 Dec 2026)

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

## A session, a person, a first day (25 Dec 2026)

| Was | Is |
|---|---|
| a simulator session was a flight form with nothing taken away: From, To, Report, Scheduled Out / In, Pilot Flying and a role; its code nowhere, its type hidden behind "Aircraft · Select"; its local column a second copy of UTC, so a start set in local was stored as UTC | SESSION: Type, Date, Session (`simSessionCode`), Device (`aircraftType`), Start, End, on Singapore's clock (`HOME_ZONE`, its record names no place); any flight field it HOLDS still shows. Its name leads the header and stands on its card where a flight's number is. No camera on it or on a positioning sector |
| sessions logged on an "A318" | the report's "318" is its code for the A320 device (`simulatorDeviceType`), for sessions imported from now; the owner's older ones are theirs to change in the form |
| fifteen flights whose remarks held an early build's bookkeeping ("[TO/LDG decision recorded] 2026-06-16", "Draft from schedule: TR517"), on their way into the printed logbook, and read as the pilot's edit by every import | `pilotRemarks` (`lib/utils/remarks.ts`), wherever remarks are shown, printed, searched or judged. Nothing stored is changed: two are signed |
| a crew card's one-line "Comment" under Phone; none of 105 cards had one | **Your Notes** under Flying Together, multi-line, kept as typed. NOT on the Flight Deck: its crew card is open beside the person it is about |
| approaches logged on every flown leg and never seen again | Summary › **Approaches**: by type, in the period and in all, last flown, each opening its flights |
| a first day with no way in: "import a report" with no button, a blank Flight tile, a green tick over "Your entries match every imported report" with none imported | the logbook's empty page leads with Import; Nothing Rostered says "Import your next roster" and its card opens the page (it is the month's end too); Discrepancies says what it is for until a report is in |

## Forms

Forms use lightweight custom hooks (`hooks/use-crew-form.tsx`, `useDraft` for a draft over a live record) rather than a form library. Validation is hand-rolled where needed. There is no React Hook Form or Zod dependency.

## Things to avoid

- Do not open a finished flight into its fields, or put a field on the page that reads it: `FlightReading` shows what is held, and Edit opens the form
- Do not stop a save over the four times' order — `checkOooi` SAYS what looks wrong ("+1", "Before Off · check", a block over 20 hours) and the record stays the pilot's
- Do not show a figure in the flight form that the row does not hold, unless something it is worked out from was changed there; and do not add an hour category's rule to the form or the store alone (`autoCategoryTimes`), or call `recalculateFlightFields` with `undefined` for switches that can be read
- Do not stand every hour category in the flight form's TIME section, or every count in TAKEOFFS & LANDINGS — what the flight holds and the seat's role time lead (`leadsTimeSection`), the rest wait behind one `FoldRow`. A figure is folded only where it is the whole flight over again (`isWholeFlight`), and the fold names it; open, every row stands in its own place, so nothing moves under a + being tapped. Elsewhere in the form never hide a row conditionally to save space (the empty Scheduled rows stay): a row that is sometimes absent is a row to hunt for
- Do not offer NOW on a flight that is not dated within a day of today (`isWithinADayOfToday`)
- Do not send the flight form back to its top when another flight opens — the depth CARRIES from flight to flight (the owner's feedback, Nov 2026: "allows easy comparison between flights"), on a phone's re-mount (the saved offset) and under a desktop's mounted form alike. Only a flight created in the last minute (`FRESH_FLIGHT_MS` — a new one, a Next Leg, a Return) starts at its top, because it is filled from the top. And offer no "USE" while the block is 0:00: a column of "USE 0:00" down an unflown sector offers to copy a zero
- Do not make the wheel's highlight row translucent — the wheel draws the selected value twice (small and rotated, then bold in the highlight), and a translucent strip showed both. `.wheel-fill` (globals.css) is opaque, on the bar AND each wheel's row (`wheelClassNames`). It is a CSS class rather than an arbitrary `bg-[color-mix(…)]`: Tailwind generated nothing for that one
- Do not write to ANOTHER record from a form control before Save — the crew card's "This is Me" switch un-flagged the current self card in the database the moment it moved, untouched by Cancel, so a stray flip left the logbook with no self card. The form changes; `handleSave` clears the other flags when it commits
- Do not cap a date wheel's past at a few years — a pilot back-filling a paper logbook enters flights from decades ago; the default is 70
- Do not make "Add Crew" open the crew picker directly, and do not lay an additional crew member out differently from the PIC/SIC rows — role on the LEFT (the menu), name on the RIGHT (the picker, for THAT row), a swipe to clear. The pick carries the row's role and index (`additionalCrewField`); address rows by index, never by crew-card id
- Do not put a flight's rows back on a simulator entry (route, report, schedule, PF, role) — only where it holds one; and do not read its stored offset of 0 as its local time
- Do not show what the pilot noted about a person on the Flight Deck — it is on their crew card
- Do not hand the year wheel a new options array per render — `yearOptions` keeps the SAME array while the range holds, and the range is anchored on TODAY (widened only when the viewed year falls outside). Anchored on the viewed year, every year spun rebuilt ~75 rows
- Do not feed the flight form's auto-save from a debounced copy of the form held in STATE (`useDebounce`) — that state change re-rendered the whole form (~300 fibers) half a second after every open and after every pause in typing, to hand the effect a value its own closure already had. It is a timer in an effect keyed on the form, reset by every change, so the closure is the latest form when it fires. And keep `FlightForm` `memo`ized on `flightId`/`isDesktop`/`editingFlight`: every caller passes inline `onFlightAdded`/`onClose` arrows the form never calls, which re-rendered it twice more on each open
- Do not bind a flight-form text input straight to `updateField` — use `DraftInput` / `RemarksField` (`useDraftText`): the field shows its own draft and commits to the form in a transition, so a key does not wait for ~50 rows to re-render. And do not size a growing textarea by `height = auto; height = scrollHeight` — that is a forced layout per key; `RemarksField` grows by a CSS mirror in the same grid cell
- Do not revalidate the whole flight list after the flight form saves ONE flight — auto-save runs every half-second of typing, and `mutate(CACHE_KEYS.flights)` read every flight back out of IndexedDB, re-sorted them and had SWR deep-compare the result for each save (~150ms at 4× on 1,200 flights, while typing). `refreshSavedFlight` writes the stored row into the cache with `insertFlightSorted` (`revalidate: false`), which keeps every other row's reference — so SWR's compare short-circuits on them — and still moves a flight whose date or time changed. It falls back to a full revalidation only when it has no stored row to hand
- Do not save an edit form's whole copy of a record — diff it against the form's BASELINE (`formPatch`) and follow the live row with `rebaseForm`. A form open across a pull otherwise sends the stale copy back as an edit and reverts the other device's work with nobody touching the form
- Do not carry a flight's OOOI times, takeoffs/landings, signature, lock or import/sync stamps into a derived flight (`deriveFlight`) — those are the record of a specific flight having happened, and copying them forward fabricates a logbook entry
- Do not mount the whole flight form in one commit — the sections under the first screen mount in `LOWER_STAGES` commits a task apart (`lowerStage`); keep the visible-or-not decision in the first frame's rAF (before it paints) so nothing pops in on screen, and do not defer when the restored depth is past `LOWER_DEFER_MAX_DEPTH_PX`. And do not let the form's live query hand back a fresh copy of the same write (`sameWrite`) — it re-renders the whole form on every open
- Do not let opening a flight write anything — a figure the form derives belongs in its baseline (`settledBaseline`), and a new derived field in `FORM_DERIVED_FIELDS`
- Do not assign a picked airport, aeroplane or crew card with a bare `updateFlight` — `lib/utils/assign-to-flight.ts` writes what follows from it
- Do not put the crew, the hours or the counters back between the times and what finishes a flight (PF, approach, signature), and do not make the pilot type a runway the app knows
- Do not take "Today" for a flight's date off the device's calendar — a flight is dated in UTC (`DatePicker`'s `utc`); at six in the morning in Singapore they are a day apart
- Do not change another sector because one was changed — offer it (`AlsoSectorsNote`), and never one flown before the change
- Do not start a blank time at 00:00, write `startOf`'s answer unasked, or let the keypad save dashes; and do not remount the time picker between two times (`step`)
- Do not take anything off a flight in the form without `withUndo`, give its date a Clear, or remove a stored signature before the new one is saved
- Do not take a flight's figures off with a change of type and say nothing
- Do not write an Undo that puts back only the field that was tapped, or puts it on whichever flight is open: the figures it made go with it, on the flight it was tapped on (a photo's Undo on the iPad wrote the old times onto the next flight)
- Do not write one of an airport's codes without the other and the offset, or a crew name without the id that is theirs (blank where there is none)
- Do not reorder the hooks in `use-flight-form.tsx`: effects run in the order they are declared, and a flight being left is saved only after the scroll is settled. And do not put a calculation back in a section or a hook: it goes in `figures.ts`, or in `flight-calculations.ts` where the store has the same rule
