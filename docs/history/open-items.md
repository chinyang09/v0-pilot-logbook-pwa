# Looked at and left, and why

## OCR engine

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

## Deferred design work (owner-approved to-do)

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

## Lower-priority items (not yet actioned)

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
