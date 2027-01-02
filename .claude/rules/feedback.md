---
paths:
  - "lib/feedback/**"
  - "app/api/feedback/**"
  - "app/?app?/feedback/**"
  - "components/feedback*.tsx"
---

# In-app feedback

## Feedback — reports written on the go (`/feedback`, `lib/feedback/`)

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
