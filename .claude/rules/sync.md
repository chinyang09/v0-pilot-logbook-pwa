---
paths:
  - "lib/sync/**"
  - "app/api/sync/**"
  - "components/providers/sync-provider.tsx"
  - "components/sync-status.tsx"
  - "components/first-sync-splash.tsx"
  - "components/lost-value-card.tsx"
  - "hooks/data/use-lost-values.ts"
  - "types/sync/**"
  - "scripts/sync-live-test/**"
  - "hooks/use-whole-logbook.ts"
---

# Sync: the protocol, field-level edits, the stored shape, the triggers

## Offline-First with Dual Database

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

## The Sync Protocol (`/api/sync`, `lib/sync/`)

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

## Field-Level Sync (`lib/sync/changes.ts`)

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

## The Canonical Document Shape (`lib/sync/schema.ts`)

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

## Sync Triggers (`lib/sync/sync-trigger-manager.ts`)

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

## Things to avoid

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
- Do not send again, whole, a request the link could not carry in time — `SyncPace`; and do not raise "syncing" for a try at a server that did not answer the last one (`outOfReach`)
- Do not delete a record on the server before its tombstone is written (`/api/sync/bulk`) — that order prevents deleted records resurrecting on other devices
- Do not write or delete a synced record by `{ userId, id }` "first match" — pick the stored copy with `newestCopies` and replace it by `_id`, and purge with `deleteMany`. Until the unique index exists a record can have two copies, and first-match updated the stale one and left a purged record standing
- Do not make `entryType`/`isSimulator` REQUIRED in the flight field table. The table's default is applied BEFORE `NORMALIZE`, so a required `entryType` would stamp "flight" on an old build's `isSimulator: true` row and turn a simulator into a flight; they are `opt` so the normalizer can still see the legacy flag
- Do not write synced documents by hand with EJSON `$numberLong` values — the engine stores numbers as BSON double, and a long is one more spelling of the same field. An admin correction must also take a fresh seq per record (reserved from `counters`), stamp `fieldVersions`, and bump the counter once more at the end, or no device ever pulls it
- Do not rebuild `normalizeFlightFromServer` as an explicit field allowlist — it must spread the server record first, or every field added since it was written is dropped on the way back down (that is how `entryType`/`isSimulator` were being lost)
- Do not settle a contested note by the later edit alone — `mergeParts`; and do not widen it to a list where a row taken off must stay off
- Do not push a whole record for an edit — `updateEntity` sends `changedFields` + `baseSeq`, and the server applies only those fields. A whole-record push from a device that hadn't caught up is what reverted other devices' edits
- Do not clear a fetch timeout before the body is read — a stalled body wedged the sync lock forever. Read inside the timeout (`fetchWithTimeout(input, init, read)`, `authFetch`)
- Do not delete a queue row the server has not confirmed, whatever it answered and however often; and do not wipe unsynced rows in a full resync
- Do not send a sync without whose logbook it is (`userId`), or call a session valid without comparing whose it is with this device's (`owner`) — a cookie left by another pilot's cancelled sign-in put one pilot's flights in the other's logbook
- Do not compare a pulled record against the local one by clock — rebase it (`planLocalApply`): the server's copy plus whatever this device has pending. Only a pending create or a dead-lettered row falls back to last-write-wins
- Do not answer "is anything queued?" by reading a table — the sync trigger manager polls that every 10 seconds for the whole session, and `getSyncQueue().length` deserialised every pending row to compare a number against zero. Use `getSyncQueueCount()`, which counts off the index
- Do not compare two queue rows by `Date.now()`, or drop a purge because the record's create is still queued — an unanswered push may have landed
- Do not keep a sync write from being a CREATION because it is typed "update" — a derived id is written from base 0
- Do not put a conflict in front of the pilot for a figure worked out, a stamp, or a note the merge kept whole (`lostValues`)
