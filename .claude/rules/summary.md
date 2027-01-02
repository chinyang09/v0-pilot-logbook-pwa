---
paths:
  - "app/?app?/summary/**"
  - "components/experience/**"
  - "components/dashboard/dashboard-calendar-panel.tsx"
  - "lib/utils/experience.ts"
  - "lib/utils/calendar-period.ts"
  - "lib/utils/export/**"
  - "lib/utils/roster/share-roster.ts"
  - "components/dashboard/period-*.tsx"
  - "hooks/use-dashboard-period.tsx"
  - "hooks/data/use-experience.ts"
  - "lib/utils/share-experience.ts"
---

# The Summary, the career's totals, what is shared, printed and exported

## The Summary Page

One column at every width, in the order the questions get asked
(`components/experience/experience-summary.tsx`):

| | Block | |
|---|---|---|
| 1 | `PeriodSummary` | what the period came to, large; day / night; then **28d · 90d · 6m · 12m · Total** with what each holds, which ARE the period control (a tap makes the page that window). The header's menu has these, 7 days and months and years by name; the calendar any range |
| 2 | Not Signed Yet | the one thing here to do |
| 3 | Flown As, Conditions, Takeoffs & Landings, Approaches, Types, Engines | `FigureSection`: the period and the Total. Under Total the other column is the last twelve months |
| 4 | `PeriodFlights` | the period's flights, each opening beside it: under the figures since Jan 2027, which a month of sectors pushed off the screen. Not under Total: that is the logbook |
| 5 | Logbook Years, Before This Logbook, Share | a year opens its months, a month becomes the period, seen from the top |

A period is worked out once (`windowFrom`), for the strip, the page and the
totals alike.

### No repetition — what was removed and where it went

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

### Charts: only where there is something to plot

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

### A flight row opens the flight in the detail panel

The list exists because the pilot is reading the period as a whole, so a row
never NAVIGATES — it opens the flight (`FlightForm`) in the detail panel, the
way a flight opens anywhere else, with the period still in place beside it or
under the overlay. It used to unfold eight fields under itself; the panel has
the whole record. The dashboard page owns that half of the panel and the
clearing; the legal page writes its own `req:` selections.

## Experience is the Summary's TOTAL column (`lib/utils/experience.ts`, 31 Dec 2026)

It was a page of its own for a week. The owner: "Summary and experience seem to
be an overlap" — hero, role, conditions, types, all twice, one over a period and
one in all (and not agreeing: the Summary called hood time on a flight a
simulator). ONE page now, ONE calculation (`experienceOf`, its `from` / `to` the
period), and every row says both: **the period · Total**. `/experience`
redirects; a tab chosen for it becomes the Summary's (`FOLDED`).

| | |
|---|---|
| figures | BLOCK, sectors, landings. A positioning sector is nothing, a simulator session its own line. Categories named by `TIME_CATEGORIES`, one holding nothing not shown, engines only where there is more than one class (`engineResolver`) |
| PIC U/S | certified only by a signature that is not the co-pilot's or a student's (`isCertified`); Not Signed Yet, right under the hero, opens the sectors by captain, with the next flight rostered together; past a dozen it is searched (name, route, month), and Sign and Send act on what is found. Under CAAS "P1 + Signed PIC U/S" adds the certified hours to P1 (Appendix B, Case B) |
| Before This Logbook | hours flown before the first entry here, one entry a type (or all together): `experienceBefore`, one whole field of the synced settings, written over what is STORED (`saveBefore`). Typed as on paper (3200:30, 3200.5), read back as H:MM. In the Total and on their type, NEVER in a period: they have no dates. An entry dated over flights already logged says in amber how many would count twice — the pilot decides |
| Share Experience | the figures as text (`experienceText`), at the page's foot |

## Share Roster and the printed logbook (`/import`, 25 Dec 2026)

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

## Things to avoid

- Do not let the summary page's flight list grow the page — it scrolls in its own bounded box, so a year-long period cannot push what is below it out of reach
- Do not give the SUMMARY page a second layout at a breakpoint — one column at every width, the same blocks in the same order; what a wider panel changes is read by CONTAINER query
- Do not make a second page, or a second calculation, of what was flown — the Summary says every figure in the period AND in all (`experienceOf`); and do not put hours from before this logbook in a period
- Do not re-add a ring for the dashboard's period hours — the one it replaced was metered against a hardcoded 100-hour max, so a week and a year drew the same arc. A ratio needs a real denominator; period block hours have none, so the form is a hero figure (with PROPORTIONAL figures — `tabular-nums` reads loose at display size). Day/night does have one and is drawn
- Do not show the engine classes where only one is flown
- Do not put a number on the dashboard twice: recency / limits / rest / expiries live in the legality panel, and the alerts bell is scoped to import notes — the one alert class the page does not otherwise show
- Do not send the dashboard's flight rows to a full page — they open the flight in the detail panel, because the reader is looking at the period as a whole and navigating away loses it. And gate every dashboard write to the panel on BOTH `isActive` and the pathname being `/`: the dashboard is keep-alive, and the pathname moves a commit before the active-route store, so on its own `isActive` let a navigation away write the ARRIVING page's selection into the dashboard's panel
- Do not recompute or reformat a figure on the way OUT of the app — the CSV export writes what is stored, named through `TIME_CATEGORIES`; and keep it oldest first, UTC, and formula-safe (`csvCell`)
- Do not put hours from before this logbook in a recent window, the 90-day recency or a duty limit — they are totals only; and do not count PIC U/S as certified on the co-pilot's own signature
- Do not add a second way to name an aircraft's type for a breakdown — `aircraftTypeResolver`
- Do not read "recent" off the logbook without leaving the roster out (`recentlyFlownKeys`), or export a flight nobody flew (`isLogged`)
- Do not print a figure in the PDF logbook that the Summary would not give (`entrySum`), cut one to fit, or leave a page without its brought forward
- Do not put another crew member, a company code or a UTC time in the roster shared with home, or call a day "Off" because nothing is known about it
- Do not call a day "Nothing rostered" for home when the pilot landed away in its first hours — away by the END of the day is away
- Do not offer a "This Year" or "This Month" by that name alone — name it, and offer the one just finished: on the 1st it is empty
- Do not set the Summary's period from another page through its context (the Flight Deck would redraw behind it) — `askPeriod`, taken as the Summary opens
