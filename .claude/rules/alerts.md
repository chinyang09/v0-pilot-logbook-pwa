---
paths:
  - "lib/alerts/**"
  - "app/api/alerts/**"
  - "components/dashboard/flight/alert-leg.tsx"
  - "lib/utils/dashboard/turn.ts"
  - "components/push-keeper.tsx"
  - "hooks/use-push-state.ts"
---

# Notifications: the aircraft not landed, a document running out, a backup due

## Notifications (`lib/alerts/`, 31 Dec 2026)

The owner, an hour before TR982 with its aeroplane still on its way in from
Haikou: "I will need a notification if aircraft doesn't land about 45mins before
our report time". A push, so it comes with the app closed.

| | Rule |
|---|---|
| 45 minutes | checked on 244 of the airline's turns at Changi that week (`lib/utils/dashboard/turn.ts`): landing to OUT takes 84 minutes at the quickest twentieth, 52 away. Taxi in 6 (the owner's 88 landings), passengers off about 15, the cabin about 25 (both estimates: no published figure found) make it ready about 45 after landing, so down 45 before the report is ready AT the report. Down 30 or less before it, 94% left ten minutes late or more; 30 to 45 before, 45% |
| line | `duty_aircraftAlertMin` (schema 16), Settings › Notifications: 30 to 90, or Off. Away from home the aeroplane is DUE about when its next crew report, so there it is told only once it is ten minutes late as well (`alertLineMs`) |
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

**Two that are about no flight** (`reminders.ts`, 2 Jan 2027; the audit's "only
the aircraft is ever told"): once a day, in the first round from noon at home
(until 2100, so a missed round is made up), not urgent.

| | |
|---|---|
| a document | as it comes inside its own warning (30 days, a passport 210), at 30, at its last week, and the day after it has gone: each once, several in one notification. Renewed, it starts again. One that lapsed before any of that was told is not news |
| a full backup | `backupDue`, once for each that has grown old |
| off | `duty_documentAlert`, `duty_backupAlert` (schema 18), both on; Settings › Notifications › Tell Me. The switch over them is the device's |

**A late inbound is read by the same turn** (`turnAt`): the deck gave an
aeroplane 30 minutes from landing to OUT, so TR119 down at 0651 for 0800 was "on
time". Now 85 at home and 55 away: "+0:16", amber, the reason beside the report
on the tile ("Report 07:00Z · TR119 · Landed 06:51Z") and "ready about 07:36Z" on
the card. A crew staying aboard needs 40 (`MIN_TURN_MIN`, 182 of the owner's).

## Things to avoid

- Do not read an aeroplane as still in the air off its list alone once it is due: `seenDown`; and do not give a turn a length anywhere but `turn.ts`
- Do not let a notification be about nothing the pilot must act on, say one thing twice, or go quiet because nothing could be asked: no answer is told
- Do not send a declarative push to a device whose worker has not said it reads one, or read a push from `event.data` alone
- Do not promise an alert the server may not be looking for (`usePushStopped`), or call it stopped because it could not be asked
- Do not leave a watch the pilot relies on to be found off in Settings: say on the duty it is for whether it is on (`AlertLeg`)
- Do not post to an address that is not a browser's push service, or leave a device registered once it is signed out
